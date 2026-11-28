"""Associate packets with phone samples using recorded UTC timestamps."""

from bisect import bisect_left
from statistics import median

from .contract import VERSION, boolean, decimal_integer, envelope, identifier, integer, numeric, objects, validate_document


class SampleIndex:
    def __init__(self, rows, rank):
        self.rows = {}
        for sample in rows:
            timestamp = sample["timestamp_ms"]
            if timestamp not in self.rows or rank(sample) < rank(self.rows[timestamp]):
                self.rows[timestamp] = sample
        self.times = sorted(self.rows)
        self.rank = rank

    def nearest(self, timestamp, tolerance):
        if timestamp is None:
            return None
        index = bisect_left(self.times, timestamp)
        candidates = self.times[max(0, index - 1):index + 1]
        if not candidates:
            return None
        match = min(candidates, key=lambda time: (abs(time - timestamp), self.rank(self.rows[time]), time))
        delta = match - timestamp
        return {"delta_ms": delta, "sample": self.rows[match]} if abs(delta) <= tolerance else None


def _accuracy(sample):
    return float("inf") if sample.get("accuracy_m") is None else sample["accuracy_m"]


def _vector(value, name):
    if not isinstance(value, dict):
        raise ValueError(f"{name} must contain x, y and z")
    for axis in "xyz":
        numeric(value.get(axis), f"{name}.{axis}")


def _phone_samples(phone, key, session_id, start, end):
    streams = phone.get("streams")
    if not isinstance(streams, dict):
        raise ValueError("phone.streams must be an object")
    for sample in objects(streams.get(key), f"streams.{key}"):
        time = integer(sample.get("timestamp_ms"), f"{key}.timestamp_ms")
        if "session_id" in sample and sample["session_id"] != session_id:
            raise ValueError(f"{key} sample belongs to another session")
        if decimal_integer(sample.get("timestamp_ns"), f"{key}.timestamp_ns") // 1_000_000 != time:
            raise ValueError(f"{key} sample timestamps disagree")
        boolean(sample.get("synthetic"), f"{key}.synthetic")
        identifier(sample.get("frame"), f"{key}.frame")
        if not isinstance(sample.get("source"), dict):
            raise ValueError(f"{key}.source must be an object")
        if start is None or end is None or not start <= time <= end:
            continue
        if sample.get("seconds_elapsed") is not None:
            numeric(sample["seconds_elapsed"], "seconds_elapsed")
        if key == "location":
            if sample["frame"] != "wgs84_geodetic":
                raise ValueError("GPS sample must use the WGS 84 geodetic frame")
            latitude = numeric(sample.get("latitude_deg"), "latitude_deg")
            longitude = numeric(sample.get("longitude_deg"), "longitude_deg")
            if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
                raise ValueError("coordinates out of range")
            if sample.get("altitude_m") is not None:
                numeric(sample["altitude_m"], "altitude_m")
            if sample.get("accuracy_m") is not None and numeric(sample["accuracy_m"], "accuracy_m") < 0:
                raise ValueError("GPS accuracy must be nonnegative")
        elif sample.get("acceleration_type") == "linear":
            _vector(sample.get("acceleration_m_s2"), "phone acceleration")
            if sample["frame"] not in ("phone_android_device", "phone_ios_device"):
                continue
        else:
            continue
        yield sample


def _deduplicate(hardware, session_id):
    unique = {}
    total = 0
    for packet in objects(hardware.get("readings"), "readings"):
        total += 1
        if packet.get("session_id") != session_id or type(packet.get("schema_version")) is not int or packet["schema_version"] != VERSION:
            raise ValueError("packet session ID or schema version does not match")
        key = (identifier(packet.get("boot_id"), "boot_id"), integer(packet.get("sequence"), "sequence"))
        if packet.get("timestamp_ms") is not None:
            integer(packet["timestamp_ms"], "hardware.timestamp_ms")
        if packet.get("uptime_ms") is not None:
            integer(packet["uptime_ms"], "hardware.uptime_ms")
        identifier(packet.get("frame"), "hardware.frame")
        source = identifier(packet.get("source"), "hardware.source")
        synthetic = boolean(packet.get("synthetic"), "hardware.synthetic")
        if source == "esp32_simulator" and not synthetic:
            raise ValueError("simulator packets must be marked synthetic")
        if packet.get("distance_mm") is not None and numeric(packet["distance_mm"], "distance_mm") < 0:
            raise ValueError("distance_mm must be nonnegative")
        if packet.get("acceleration_m_s2") is not None:
            _vector(packet["acceleration_m_s2"], "hardware acceleration")
            if packet.get("acceleration_type") not in ("linear", "total", "unknown"):
                raise ValueError("hardware acceleration_type must be linear, total, or unknown")
        if packet.get("angular_velocity_rad_s") is not None:
            _vector(packet["angular_velocity_rad_s"], "hardware angular velocity")
        packet = {**dict.fromkeys((
            "timestamp_ms", "uptime_ms", "distance_mm", "acceleration_m_s2",
            "acceleration_type", "angular_velocity_rad_s",
        )), **packet}
        if key in unique and unique[key] != packet:
            raise ValueError(f"conflicting retransmission for sequence {key[1]}")
        unique[key] = packet
    packets = sorted(unique.values(), key=lambda p: (
        p.get("timestamp_ms") is None, p.get("timestamp_ms") or 0, p["boot_id"], p["sequence"],
    ))
    return packets, total - len(packets)


def merge(phone, hardware, *, gps_tolerance_ms=1000, acceleration_tolerance_ms=100, gps_low_confidence_m=25):
    session = validate_document(phone, "phone_telemetry")
    hardware_session = validate_document(hardware, "hardware_telemetry")
    session_id = session["session_id"]
    if session_id != hardware_session["session_id"]:
        raise ValueError("phone and hardware session IDs differ")
    for field in ("start_ms", "end_ms"):
        if session.get(field) is not None and hardware_session.get(field) is not None and session[field] != hardware_session[field]:
            raise ValueError(f"phone and hardware session {field} differ")
    integer(gps_tolerance_ms, "gps_tolerance_ms")
    integer(acceleration_tolerance_ms, "acceleration_tolerance_ms")
    gps_low_confidence_m = numeric(gps_low_confidence_m, "gps_low_confidence_m")
    if gps_low_confidence_m < 0:
        raise ValueError("GPS confidence threshold must be nonnegative")
    start, end = session.get("start_ms"), session.get("end_ms")
    gps = SampleIndex(_phone_samples(phone, "location", session_id, start, end), _accuracy)
    accel = SampleIndex(_phone_samples(phone, "accelerometer", session_id, start, end), lambda _: 0)
    packets, duplicates = _deduplicate(hardware, session_id)
    cameras = objects(hardware.get("cameras", []), "cameras")
    for camera in cameras:
        if camera.get("session_id") != session_id:
            raise ValueError("camera session ID differs from phone session")
        identifier(camera.get("capture_id"), "camera.capture_id")
        identifier(camera.get("source"), "camera.source")
        boolean(camera.get("synthetic"), "camera.synthetic")
        if camera.get("timestamp_ms") is not None:
            integer(camera["timestamp_ms"], "camera.timestamp_ms")

    observations = []
    outside_session = 0
    for packet in packets:
        timestamp = packet.get("timestamp_ms")
        if timestamp is not None and ((start is not None and timestamp < start) or (end is not None and timestamp > end)):
            outside_session += 1
            continue
        location = gps.nearest(timestamp, gps_tolerance_ms)
        if location:
            location["low_confidence"] = _accuracy(location["sample"]) > gps_low_confidence_m
        phone_accel = accel.nearest(timestamp, acceleration_tolerance_ms)
        effective = None
        if packet.get("acceleration_m_s2") is not None:
            effective = _acceleration(packet, 0)
        elif phone_accel:
            effective = _acceleration(phone_accel["sample"], phone_accel["delta_ms"])
        synthetic = (session["synthetic"] or hardware_session["synthetic"] or packet["synthetic"]
                     or bool(location and location["sample"]["synthetic"])
                     or bool(phone_accel and phone_accel["sample"]["synthetic"]))
        observations.append({
            "hardware": packet, "gps_match": location, "phone_acceleration_match": phone_accel,
            "effective_acceleration": effective, "synthetic": synthetic,
        })
    synthetic = session["synthetic"] or hardware_session["synthetic"] or any(row["synthetic"] for row in [*packets, *observations, *cameras])
    result = envelope("merged_observations", {**session, "synthetic": synthetic}, observations=observations, cameras=cameras)
    result["summary"] = _summary(phone, observations, len(packets), duplicates, outside_session, start, end)
    result["matching"] = {"gps_tolerance_ms": gps_tolerance_ms, "acceleration_tolerance_ms": acceleration_tolerance_ms,
                          "gps_low_confidence_m": gps_low_confidence_m}
    return result


def _acceleration(sample, delta):
    return {
        "values_m_s2": sample["acceleration_m_s2"], "acceleration_type": sample["acceleration_type"],
        "frame": sample["frame"], "source": sample["source"], "synthetic": sample["synthetic"], "delta_ms": delta,
    }


def _match_summary(matches, total):
    deltas = [item["delta_ms"] for item in matches]
    return {
        "matched": len(matches), "unmatched": total - len(matches),
        "match_rate": len(matches) / total if total else None,
        "min_delta_ms": min(deltas, default=None), "max_delta_ms": max(deltas, default=None),
        "median_absolute_delta_ms": median(map(abs, deltas)) if deltas else None,
    }


def _summary(phone, observations, packet_count, duplicates, outside, start, end):
    locations = [row["gps_match"] for row in observations if row["gps_match"]]
    acceleration = [row["phone_acceleration_match"] for row in observations if row["phone_acceleration_match"]]
    accuracy = [item["sample"]["accuracy_m"] for item in locations if item["sample"].get("accuracy_m") is not None]
    accuracy.sort()
    middle = len(accuracy) // 2
    median_accuracy = None
    if accuracy:
        median_accuracy = accuracy[middle] if len(accuracy) % 2 else accuracy[middle - 1] + (accuracy[middle] - accuracy[middle - 1]) / 2
    return {
        "duration_ms": end - start if start is not None and end is not None else None,
        "phone_file_counts": phone.get("file_counts", {}), "phone_pre_session_counts": phone.get("pre_session_counts", {}),
        "received_packets": packet_count + duplicates, "duplicates_removed": duplicates,
        "outside_session_packets": outside, "observations": len(observations),
        "gps": {
            **_match_summary(locations, len(observations)),
            "low_confidence": sum(item["low_confidence"] for item in locations),
            "unknown_accuracy": len(locations) - len(accuracy),
            "median_accuracy_m": median_accuracy,
        },
        "phone_acceleration": _match_summary(acceleration, len(observations)),
        "no_effective_acceleration": sum(row["effective_acceleration"] is None for row in observations),
    }
