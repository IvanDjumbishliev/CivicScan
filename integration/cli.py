"""Run with python3 -m integration.cli from the repository root."""

import argparse
import csv
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile
from zlib import error as CompressionError

from .contract import scalar, validate_document

from .importer import import_phone
from .simulator import simulate
from .sync import merge


def _invalid_constant(value):
    raise ValueError(f"invalid JSON number {value}")


def _unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate field in JSON input")
        result[key] = value
    return result


def _read(path):
    with path.open(encoding="utf-8") as stream:
        return json.load(
            stream, parse_constant=_invalid_constant,
            parse_float=lambda value: scalar(value, "JSON number"), object_pairs_hook=_unique_fields,
        )


def _json(data):
    return json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def _write(path, callback):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=path.parent, delete=False) as stream:
            temporary = Path(stream.name)
            callback(stream)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _write_json(path, value):
    _write(path, lambda stream: stream.write(_json(value)))


def _inspection(phone):
    session = phone["session"]
    start, end = session["start_ms"], session["end_ms"]
    return {
        "metadata": phone["metadata"], "session": session,
        "duration_ms": end - start if start is not None and end is not None else None,
        "file_counts": phone["file_counts"], "missing_sensors": phone["missing_sensors"],
        "pre_session_counts": phone["pre_session_counts"],
    }


def _spreadsheet_safe(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def _csv_observations(document, stream):
    if document.get("kind") != "merged_observations":
        raise ValueError("CSV export requires merged observations")
    writer = csv.writer(stream)
    writer.writerow((
        "schema_version", "timestamp_ms", "sequence", "distance_mm", "gps_latitude_deg",
        "gps_longitude_deg", "gps_accuracy_m", "gps_delta_ms", "gps_low_confidence",
        "accel_x_m_s2", "accel_y_m_s2", "accel_z_m_s2", "acceleration_type", "acceleration_frame",
        "acceleration_delta_ms", "synthetic",
    ))
    for row in document["observations"]:
        packet = row["hardware"]
        match = row["gps_match"] or {}
        location = match.get("sample", {})
        acceleration = row["effective_acceleration"] or {}
        values = (
            document["schema_version"], packet["timestamp_ms"], packet["sequence"], packet["distance_mm"],
            location.get("latitude_deg"), location.get("longitude_deg"), location.get("accuracy_m"),
            match.get("delta_ms"), match.get("low_confidence"),
            *(acceleration.get("values_m_s2", {}).get(axis) for axis in "xyz"),
            acceleration.get("acceleration_type"), acceleration.get("frame"), acceleration.get("delta_ms"),
            row["synthetic"],
        )
        writer.writerow(map(_spreadsheet_safe, values))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("inspect", "import-phone"):
        command = commands.add_parser(name)
        command.add_argument("zip", type=Path)
        command.add_argument("--synthetic", action="store_true", help="flag every imported sample as synthetic")
        if name == "import-phone":
            command.add_argument("--session-id")
            command.add_argument("--out", required=True, type=Path)
    simulator = commands.add_parser("simulate")
    simulator.add_argument("--phone", required=True, type=Path)
    simulator.add_argument("--out", required=True, type=Path)
    for name, default in (("period-ms", 100), ("seed", 1), ("drop-every", 0), ("duplicate-every", 0), ("reorder-window", 1)):
        simulator.add_argument(f"--{name}", type=int, default=default)
    simulator.add_argument("--distance-mm", type=float, default=180)
    simulator.add_argument("--noise-mm", type=float, default=10)
    simulator.add_argument("--missing-imu", action="store_true")
    merger = commands.add_parser("merge")
    merger.add_argument("--phone", required=True, type=Path)
    merger.add_argument("--hardware", required=True, type=Path)
    merger.add_argument("--out", required=True, type=Path)
    merger.add_argument("--gps-tolerance-ms", type=int, default=1000)
    merger.add_argument("--acceleration-tolerance-ms", type=int, default=100)
    merger.add_argument("--gps-low-confidence-m", type=float, default=25)
    exporter = commands.add_parser("export")
    exporter.add_argument("input", type=Path)
    exporter.add_argument("--format", choices=("json", "csv"), required=True)
    exporter.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)

    try:
        inputs = [getattr(args, key, None) for key in ("zip", "phone", "hardware", "input")]
        if hasattr(args, "out") and any(path is not None and path.resolve() == args.out.resolve() for path in inputs):
            raise ValueError("--out must differ from the input files")
        if args.command == "inspect":
            sys.stdout.write(_json(_inspection(import_phone(args.zip, synthetic=args.synthetic))))
        elif args.command == "import-phone":
            _write_json(args.out, import_phone(args.zip, session_id=args.session_id, synthetic=args.synthetic))
        elif args.command == "simulate":
            hardware = simulate(
                _read(args.phone), period_ms=args.period_ms, seed=args.seed, distance_mm=args.distance_mm,
                noise_mm=args.noise_mm, missing_imu=args.missing_imu, drop_every=args.drop_every,
                duplicate_every=args.duplicate_every, reorder_window=args.reorder_window,
            )
            _write_json(args.out, hardware)
        elif args.command == "merge":
            merged = merge(
                _read(args.phone), _read(args.hardware), gps_tolerance_ms=args.gps_tolerance_ms,
                acceleration_tolerance_ms=args.acceleration_tolerance_ms, gps_low_confidence_m=args.gps_low_confidence_m,
            )
            _write_json(args.out, merged)
            sys.stdout.write(_json({"synthetic": merged["session"]["synthetic"], **merged["summary"]}))
        else:
            document = _read(args.input)
            kind = document.get("kind") if isinstance(document, dict) else None
            if kind not in ("phone_telemetry", "hardware_telemetry", "merged_observations"):
                raise ValueError("expected a toolkit exchange document")
            validate_document(document, kind)
            if args.format == "csv":
                _write(args.out, lambda stream: _csv_observations(document, stream))
            else:
                _write_json(args.out, document)
    except (ValueError, TypeError, KeyError, OSError, BadZipFile, csv.Error, CompressionError, EOFError, RuntimeError) as error:
        parser.exit(2, f"error: {error}\n")


if __name__ == "__main__":
    main()
