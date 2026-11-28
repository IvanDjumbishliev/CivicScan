"""Read selected Android Sensor Logger CSV streams without extracting the ZIP."""

import csv
from io import TextIOWrapper
from pathlib import PurePosixPath
from uuid import uuid4
from zipfile import ZipFile

from .contract import MOTION, SENSORS, boolean, decimal_integer, envelope, identifier, integer, scalar

FILES = dict(zip(SENSORS, ("Location.csv", "Accelerometer.csv", "TotalAcceleration.csv", "Gravity.csv", "Gyroscope.csv")))
SUPPLEMENTAL = {
    "Orientation.csv": ("qx", "qy", "qz", "qw"),
    "GyroscopeUncalibrated.csv": ("x", "y", "z"),
    "AccelerometerUncalibrated.csv": ("x", "y", "z"),
}
MAX_CSV_BYTES = 16 * 1024 * 1024
MAX_RECORDING_BYTES = 64 * 1024 * 1024
MAX_CSV_ROWS = 100_000
KNOWN_FILES = ("Metadata.csv", *FILES.values(), *SUPPLEMENTAL, "Annotation.csv")


def _rows(archive, member, name, required=()):
    if member.file_size == 0:
        return
    with archive.open(member) as raw, TextIOWrapper(raw, encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        try:
            headers = next(([value.strip() for value in row] for row in reader if row), [])
            if not headers:
                return
            canonical = [header.casefold() for header in headers] if name == "Metadata.csv" else headers
            if "" in headers or len(set(canonical)) != len(headers):
                raise ValueError(f"{name}: blank or duplicate headers")
            missing = set(required) - set(headers)
            if missing:
                raise ValueError(f"{name}: missing headers {', '.join(sorted(missing))}")
            for count, row in enumerate((row for row in reader if row), 1):
                if count > MAX_CSV_ROWS:
                    raise ValueError(f"{name}: exceeds {MAX_CSV_ROWS} CSV rows")
                if len(row) != len(headers):
                    raise ValueError(f"{name}:{reader.line_num}: incorrect column count")
                yield reader.line_num, dict(zip(headers, row))
        except (csv.Error, UnicodeError) as error:
            raise ValueError(f"{name}:{reader.line_num}: malformed CSV: {error}") from error

def _timestamp(row):
    original = row["time"].strip()
    ns = decimal_integer(original, "time")
    return ns, original, integer(ns // 1_000_000, "timestamp_ms")


def _optional(row, field):
    value = row.get(field, "").strip()
    return scalar(value, field) if value else None


def _location(row):
    latitude, longitude = (scalar(row[key], key) for key in ("latitude", "longitude"))
    if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
        raise ValueError("coordinates out of range")
    accuracy = _optional(row, "horizontalAccuracy")
    return {
        "latitude_deg": latitude, "longitude_deg": longitude,
        "accuracy_m": accuracy if accuracy is not None and accuracy >= 0 else None,
        "altitude_m": _optional(row, "altitude"), "frame": "wgs84_geodetic",
    }


def import_phone(path, *, session_id=None, synthetic=False):
    boolean(synthetic, "synthetic")
    streams = {sensor: [] for sensor in SENSORS}
    canonical = {name.lower(): name for name in KNOWN_FILES}
    counts = dict.fromkeys(KNOWN_FILES, 0)
    first_supplemental = latest_ns = None
    with ZipFile(path) as archive:
        members = {}
        for member in archive.infolist():
            name = canonical.get(PurePosixPath(member.filename).name.lower())
            if not name or member.is_dir() or member.filename.startswith("__MACOSX/"):
                continue
            if member.file_size > MAX_CSV_BYTES:
                raise ValueError(f"{name}: exceeds the uncompressed CSV size limit")
            if name in members:
                raise ValueError(f"ZIP contains multiple {name} files")
            members[name] = member

        if sum(member.file_size for member in members.values()) > MAX_RECORDING_BYTES:
            raise ValueError("recording exceeds the total uncompressed CSV size limit")

        meta = {}
        if "Metadata.csv" in members:
            rows = list(_rows(archive, members["Metadata.csv"], "Metadata.csv"))
            if len(rows) > 1:
                raise ValueError("Metadata.csv must contain at most one recording row")
            if rows:
                counts["Metadata.csv"] = 1
                meta = {key.lower(): value.strip() for key, value in rows[0][1].items()}
        raw_start = meta.get("recording epoch time", "")
        start = integer(decimal_integer(raw_start, "recording epoch time"), "recording epoch time") if raw_start else None
        platform = meta.get("platform", "").lower()
        platform = platform if platform in ("android", "ios") else None
        standardised = meta.get("standardisation", "").lower()
        if platform == "android" or (platform == "ios" and standardised == "true"):
            frame = "phone_android_device"
        elif platform == "ios" and standardised == "false":
            frame = "phone_ios_device"
        else:
            frame = "phone_device_unknown"

        for sensor, name in FILES.items():
            if name not in members:
                continue
            required = ("time", "latitude", "longitude") if sensor == "location" else ("time", "x", "y", "z")
            for line, row in _rows(archive, members[name], name, required):
                try:
                    ns, original, ms = _timestamp(row)
                    if sensor == "location":
                        values = _location(row)
                    else:
                        field, kind = MOTION[sensor]
                        values = {field: {axis: scalar(row[axis], axis) for axis in "xyz"}, "frame": frame}
                        if kind:
                            values["acceleration_type"] = kind
                    elapsed = _optional(row, "seconds_elapsed")
                except ValueError as error:
                    raise ValueError(f"{name}:{line}: {error}") from error
                streams[sensor].append({
                    "timestamp_ms": ms, "timestamp_ns": original, "seconds_elapsed": elapsed,
                    "source": {"system": "sensor_logger", "file": name, "sensor": sensor},
                    "synthetic": synthetic, **values,
                })
                latest_ns = ns if latest_ns is None else max(latest_ns, ns)
            counts[name] = len(streams[sensor])
            streams[sensor].sort(key=lambda item: int(item["timestamp_ns"]))

        for name, fields in SUPPLEMENTAL.items():
            if name not in members:
                continue
            for line, row in _rows(archive, members[name], name, ("time", *fields)):
                try:
                    ns, _, _ = _timestamp(row)
                    for field in fields:
                        scalar(row[field], field)
                except ValueError as error:
                    raise ValueError(f"{name}:{line}: {error}") from error
                first_supplemental = ns if first_supplemental is None else min(first_supplemental, ns)
                latest_ns = ns if latest_ns is None else max(latest_ns, ns)
                counts[name] += 1
        if "Annotation.csv" in members:
            counts["Annotation.csv"] = sum(1 for _ in _rows(archive, members["Annotation.csv"], "Annotation.csv"))

    earliest = min((int(rows[0]["timestamp_ns"]) for rows in streams.values() if rows), default=None)
    if first_supplemental is not None:
        earliest = min(first_supplemental, earliest) if earliest is not None else first_supplemental
    start_basis = "metadata" if start is not None else "inferred_first_sample" if earliest is not None else "unknown"
    if start is None and earliest is not None:
        start = earliest // 1_000_000
    end = latest_ns // 1_000_000 if latest_ns is not None and (start is None or latest_ns >= start * 1_000_000) else None
    pre_session = {
        sensor: sum(sample["timestamp_ms"] < start for sample in rows) if start is not None else 0
        for sensor, rows in streams.items()
    }
    session_id = identifier(session_id if session_id is not None else str(uuid4()), "session_id")
    for samples in streams.values():
        for sample in samples:
            sample["session_id"] = session_id
    session = {
        "session_id": session_id,
        "start_ms": start, "start_basis": start_basis,
        "end_ms": end, "end_basis": "inferred_latest_sensor_sample" if end is not None else "unknown",
        "synthetic": synthetic,
    }
    return envelope(
        "phone_telemetry", session, streams=streams,
        metadata={"platform": platform, "standardised": {"true": True, "false": False}.get(standardised)},
        file_counts={name: counts[name] for name in KNOWN_FILES if name in members},
        missing_sensors=[sensor for sensor, name in FILES.items() if name not in members],
        pre_session_counts=pre_session,
    )
