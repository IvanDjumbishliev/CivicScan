import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from integration.importer import import_phone
from integration.simulator import simulate
from integration.sync import merge
from integration.tests.fixture import BASE, write_fixture


class ReviewRegressions(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.archive = self.root / "synthetic.zip"
        write_fixture(self.archive)
        self.phone = import_phone(self.archive)

    def test_session_collision_and_inconsistent_session_data(self):
        other = import_phone(self.archive)
        self.assertEqual(other["session"]["start_ms"], self.phone["session"]["start_ms"])
        self.assertNotEqual(other["session"]["session_id"], self.phone["session"]["session_id"])
        with self.assertRaisesRegex(ValueError, "session IDs differ"):
            merge(other, simulate(self.phone))

        hardware = simulate(self.phone)
        hardware["session"]["end_ms"] += 1
        with self.assertRaisesRegex(ValueError, "end_ms differ"):
            merge(self.phone, hardware)

        self.phone["streams"]["location"] = other["streams"]["location"]
        with self.assertRaisesRegex(ValueError, "another session"):
            merge(self.phone, simulate(self.phone))

    def test_inferred_stop_requires_valid_sensor_values(self):
        write_fixture(self.archive, {
            "Orientation.csv": f"time,qx,qy,qz,qw\n{BASE + 100_000_000_000},0,NaN,0,1\n",
        })
        with self.assertRaisesRegex(ValueError, r"Orientation.csv:2: qy must be finite"):
            import_phone(self.archive)
        write_fixture(self.archive, {
            "Annotation.csv": f"time,message\n{BASE + 100_000_000_000},synthetic note\n",
        })
        phone = import_phone(self.archive)
        self.assertEqual(phone["session"]["end_basis"], "inferred_latest_sensor_sample")
        self.assertEqual(phone["session"]["end_ms"] - phone["session"]["start_ms"], 2700)

    def test_phone_timestamp_mismatch_and_invalid_gps_values(self):
        hardware = simulate(self.phone)
        original = self.phone["streams"]["location"][1]
        for changes, message in (
            ({"timestamp_ns": str(BASE + 1)}, "timestamps disagree"),
            ({"latitude_deg": 91}, "out of range"),
            ({"longitude_deg": None}, "must be a number"),
            ({"accuracy_m": float("inf")}, "must be finite"),
            ({"altitude_m": float("nan")}, "must be finite"),
            ({"frame": "phone_android_device"}, "WGS 84"),
        ):
            with self.subTest(field=next(iter(changes))):
                self.phone["streams"]["location"][1] = {**original, **changes}
                with self.assertRaisesRegex(ValueError, message):
                    merge(self.phone, hardware)

    def test_unknown_phone_frame_is_not_a_fallback(self):
        self.phone["streams"]["accelerometer"][0]["frame"] = "phone_device_unknown"
        hardware = simulate(self.phone, missing_imu=True)
        result = merge(self.phone, hardware, acceleration_tolerance_ms=0)
        self.assertIsNone(result["observations"][0]["effective_acceleration"])

    def test_faults_preserve_measurements_and_duplicate_packets_are_independent(self):
        baseline = {row["sequence"]: row for row in simulate(self.phone)["readings"]}
        faulted = simulate(self.phone, drop_every=3, duplicate_every=2, reorder_window=5)["readings"]
        self.assertTrue(all(row == baseline[row["sequence"]] for row in faulted))
        self.assertTrue(all(row["sequence"] % 3 for row in faulted))
        duplicates = [row for row in faulted if row["sequence"] == 2]
        self.assertEqual(len(duplicates), 2)
        duplicates[0]["acceleration_m_s2"]["x"] = 999
        self.assertNotEqual(*duplicates)
        self.assertNotEqual(
            baseline[1]["boot_id"], simulate(self.phone, period_ms=50)["readings"][0]["boot_id"],
        )

    def test_nullable_packet_fields_and_uptime(self):
        hardware = simulate(self.phone)
        reading = hardware["readings"][0]
        reading.pop("distance_mm")
        hardware["readings"].append({**reading, "distance_mm": None})
        result = merge(self.phone, hardware)
        self.assertIsNone(result["observations"][0]["hardware"]["distance_mm"])
        self.assertEqual(result["summary"]["duplicates_removed"], 1)
        reading["uptime_ms"] = -1
        with self.assertRaisesRegex(ValueError, "hardware.uptime_ms"):
            merge(self.phone, hardware)

    def test_archive_limits_and_ambiguous_members(self):
        with patch("integration.importer.MAX_CSV_BYTES", 16):
            with self.assertRaisesRegex(ValueError, "uncompressed CSV size"):
                import_phone(self.archive)
        with patch("integration.importer.MAX_CSV_ROWS", 1):
            with self.assertRaisesRegex(ValueError, "exceeds 1 CSV rows"):
                import_phone(self.archive)
        with ZipFile(self.archive, "a") as archive:
            archive.writestr("../Location.csv", "time,latitude,longitude\n")
        with self.assertRaisesRegex(ValueError, "multiple Location.csv"):
            import_phone(self.archive)
        self.assertFalse((self.root / "Location.csv").exists())

    def test_malformed_csv_context_and_duplicate_metadata_headers(self):
        write_fixture(self.archive, {"Gyroscope.csv": 'time,x,y,z\n\n"missing end quote'})
        with self.assertRaisesRegex(ValueError, r"Gyroscope.csv:3: malformed CSV"):
            import_phone(self.archive)
        write_fixture(self.archive, {"Metadata.csv": "platform,Platform\nandroid,ios\n"})
        with self.assertRaisesRegex(ValueError, "Metadata.csv: blank or duplicate headers"):
            import_phone(self.archive)

    def test_merge_and_export_reject_device_identifiers(self):
        hardware = simulate(self.phone)
        hardware["readings"][0]["device_id"] = "synthetic-private-id"
        with self.assertRaisesRegex(ValueError, "omit raw device identifiers"):
            merge(self.phone, hardware)
        path = self.root / "hardware.json"
        path.write_text(json.dumps(hardware))
        result = self.export(path, "json")
        self.assertEqual(result.returncode, 2)
        self.assertIn("omit raw device identifiers", result.stderr)
        self.assertNotIn("synthetic-private-id", result.stderr)
        self.assertFalse((self.root / "export.json").exists())

    def test_csv_formula_text_and_invalid_json_numbers(self):
        hardware = simulate(self.phone)
        hardware["readings"][0]["frame"] = "=1+1"
        result = merge(self.phone, hardware)
        path = self.root / "merged.json"
        path.write_text(json.dumps(result))
        completed = self.export(path, "csv")
        self.assertEqual(completed.returncode, 0, completed.stderr)
        with (self.root / "export.csv").open(newline="") as stream:
            first = next(csv.DictReader(stream))
            self.assertEqual(first["acceleration_frame"], "'=1+1")
            self.assertEqual(first["synthetic"], "True")
        for invalid in ('{"x": 1e999}', '{"synthetic": true, "synthetic": false}'):
            with self.subTest(invalid=invalid):
                path.write_text(invalid)
                self.assertEqual(self.export(path, "csv").returncode, 2)

    def export(self, path, kind):
        return subprocess.run(
            [sys.executable, "-m", "integration.cli", "export", str(path), "--format", kind,
             "--out", str(self.root / f"export.{kind}")], capture_output=True, text=True,
        )
