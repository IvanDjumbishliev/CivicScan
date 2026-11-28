import json
from pathlib import Path
import tempfile
import unittest

from integration.importer import import_phone
from integration.simulator import simulate
from integration.sync import merge
from integration.tests.fixture import BASE, START, write_fixture


class ToolkitTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "private.zip"
        write_fixture(self.path)

    def test_exact_timestamps_and_metadata_privacy(self):
        phone = import_phone(self.path, synthetic=True)
        self.assertEqual(phone["session"]["start_ms"], START)
        self.assertEqual(phone["session"]["start_basis"], "metadata")
        self.assertEqual(phone["session"]["end_ms"], START + 2700)
        self.assertEqual(phone["session"]["end_basis"], "inferred_latest_sensor_sample")
        sample = phone["streams"]["accelerometer"][0]
        self.assertEqual(sample["timestamp_ns"], str(BASE + 999_999))
        self.assertEqual(sample["timestamp_ms"], START)
        self.assertEqual(sample["acceleration_m_s2"]["x"], 0.1)
        self.assertEqual(sample["acceleration_type"], "linear")
        self.assertEqual(phone["streams"]["total_acceleration"][0]["acceleration_type"], "total")
        self.assertIn("gravity_m_s2", phone["streams"]["gravity"][0])
        self.assertIn("angular_velocity_rad_s", phone["streams"]["gyroscope"][0])
        self.assertEqual(phone["file_counts"]["Annotation.csv"], 0)
        self.assertEqual(set(phone["metadata"]), {"platform", "standardised"})
        self.assertNotIn("synthetic-private", json.dumps(phone))

    def test_variable_intervals_and_pre_session_sample(self):
        phone = import_phone(self.path)
        times = [item["timestamp_ms"] - START for item in phone["streams"]["accelerometer"]]
        self.assertEqual(times, [0, 41, 159])
        self.assertEqual(phone["pre_session_counts"]["location"], 1)
        result = merge(phone, simulate(phone, period_ms=100))
        first = result["observations"][0]
        self.assertEqual(first["gps_match"]["delta_ms"], 200)
        self.assertEqual(first["gps_match"]["sample"]["accuracy_m"], 40)
        self.assertTrue(first["gps_match"]["low_confidence"])
        self.assertEqual(first["effective_acceleration"]["frame"], "esp32_body")

    def test_nearest_gps_tolerance_and_nulls(self):
        phone = import_phone(self.path)
        hardware = simulate(phone)
        result = merge(phone, hardware, gps_tolerance_ms=200)
        self.assertIsNotNone(result["observations"][0]["gps_match"])
        self.assertIsNone(result["observations"][5]["gps_match"])
        self.assertIsNone(merge(phone, hardware, gps_tolerance_ms=199)["observations"][0]["gps_match"])
        self.assertIsNone(merge(phone, hardware)["observations"][-1]["gps_match"])
        self.assertGreater(result["summary"]["gps"]["unmatched"], 0)

    def test_accuracy_ties_and_unknown_accuracy(self):
        phone = import_phone(self.path)
        phone["streams"]["location"][1]["accuracy_m"] = None
        hardware = simulate(phone, period_ms=50)
        result = merge(phone, hardware)
        self.assertTrue(result["observations"][0]["gps_match"]["low_confidence"])
        self.assertIsNone(result["observations"][0]["gps_match"]["sample"]["accuracy_m"])
        match = result["observations"][17]["gps_match"]
        self.assertEqual(match["delta_ms"], 650)
        self.assertFalse(match["low_confidence"])

    def test_missing_imu_fallback_retains_type_and_frame(self):
        phone = import_phone(self.path)
        hardware = simulate(phone, missing_imu=True, period_ms=100)
        result = merge(phone, hardware)
        first = result["observations"][0]
        self.assertEqual(first["effective_acceleration"]["frame"], "phone_android_device")
        self.assertEqual(first["effective_acceleration"]["source"]["sensor"], "accelerometer")
        self.assertEqual(first["effective_acceleration"]["acceleration_type"], "linear")
        self.assertIsNone(first["hardware"]["angular_velocity_rad_s"])
        self.assertIsNone(result["observations"][3]["effective_acceleration"])
        self.assertEqual(result["observations"][2]["effective_acceleration"]["delta_ms"], -41)
        self.assertIsNone(merge(phone, hardware, acceleration_tolerance_ms=40)["observations"][2]["effective_acceleration"])
        phone["streams"]["accelerometer"][0]["acceleration_type"] = "total"
        self.assertIsNone(merge(phone, hardware, acceleration_tolerance_ms=0)["observations"][0]["effective_acceleration"])

    def test_missing_empty_and_inferred_boundaries(self):
        write_fixture(self.path, {"Metadata.csv": None, "Location.csv": None, "Gravity.csv": ""})
        phone = import_phone(self.path)
        self.assertEqual(phone["session"]["start_basis"], "inferred_first_sample")
        self.assertEqual(phone["streams"]["location"], [])
        self.assertIn("location", phone["missing_sensors"])
        self.assertNotIn("gravity", phone["missing_sensors"])
        self.assertIsNone(merge(phone, simulate(phone))["observations"][0]["gps_match"])

    def test_empty_recording(self):
        write_fixture(self.path, {name: None for name in (
            "Metadata.csv", "Location.csv", "Accelerometer.csv", "Gravity.csv", "Gyroscope.csv", "TotalAcceleration.csv", "Orientation.csv",
        )})
        phone = import_phone(self.path)
        self.assertIsNone(phone["session"]["start_ms"])
        self.assertIsNone(phone["session"]["end_ms"])
        with self.assertRaisesRegex(ValueError, "time boundaries"):
            simulate(phone)

    def test_drops_duplicates_order_and_determinism(self):
        phone = import_phone(self.path)
        options = dict(seed=42, drop_every=4, duplicate_every=3, reorder_window=4)
        hardware = simulate(phone, **options)
        self.assertEqual(hardware, simulate(phone, **options))
        sequences = [packet["sequence"] for packet in hardware["readings"]]
        self.assertNotEqual(sequences, sorted(sequences))
        self.assertNotIn(4, sequences)
        result = merge(phone, hardware)
        self.assertEqual(result["summary"]["received_packets"], len(sequences))
        self.assertEqual(result["summary"]["duplicates_removed"], len(sequences) - len(set(sequences)))
        self.assertEqual([row["hardware"]["sequence"] for row in result["observations"]], sorted(set(sequences)))
        altered = {**hardware["readings"][0], "distance_mm": 0}
        hardware["readings"].append(altered)
        with self.assertRaisesRegex(ValueError, "conflicting"):
            merge(phone, hardware)

    def test_invalid_data_rejected(self):
        for overrides, error in (
            ({"Gyroscope.csv": "time,seconds_elapsed,x,y,z\n1.0,0,0,0,0\n"}, "decimal integer"),
            ({"Gyroscope.csv": "time,seconds_elapsed,x,y\n"}, "missing headers"),
            ({"Gyroscope.csv": f"time,x,y,z\n{BASE},NaN,0,0\n"}, "finite"),
            ({"Metadata.csv": "platform,recording epoch time\nandroid,abcd\n"}, "recording epoch time"),
        ):
            with self.subTest(overrides=overrides):
                write_fixture(self.path, overrides)
                with self.assertRaisesRegex(ValueError, error):
                    import_phone(self.path)

    def test_unresolved_clock_and_camera_metadata(self):
        phone = import_phone(self.path)
        hardware = simulate(phone, missing_imu=True)
        hardware["readings"][0]["timestamp_ms"] = None
        hardware["cameras"] = [{
            "capture_id": "synthetic-camera-1", "session_id": phone["session"]["session_id"],
            "timestamp_ms": None, "source": "simulated_camera", "synthetic": True,
        }]
        result = merge(phone, hardware)
        sample = result["observations"][-1]
        self.assertIsNone(sample["gps_match"])
        self.assertIsNone(sample["phone_acceleration_match"])
        self.assertIsNone(sample["effective_acceleration"])
        self.assertEqual(result["cameras"], hardware["cameras"])

    def test_synthetic_label_propagates(self):
        phone = import_phone(self.path, synthetic=True)
        self.assertTrue(phone["session"]["synthetic"])
        self.assertTrue(phone["streams"]["location"][0]["synthetic"])
        phone = import_phone(self.path)
        self.assertFalse(phone["session"]["synthetic"])
        hardware = simulate(phone)
        self.assertTrue(all(packet["synthetic"] for packet in hardware["readings"]))
        result = merge(phone, hardware)
        self.assertTrue(result["session"]["synthetic"])
        self.assertTrue(all(row["synthetic"] for row in result["observations"]))
        self.assertFalse(result["observations"][0]["gps_match"]["sample"]["synthetic"])
        hardware["readings"][0]["synthetic"] = False
        with self.assertRaisesRegex(ValueError, "marked synthetic"):
            merge(phone, hardware)


if __name__ == "__main__":
    unittest.main()
