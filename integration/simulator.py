"""Deterministic simulated ESP32 packets and delivery faults."""

from copy import deepcopy
from hashlib import sha256
import random

from .contract import VERSION, boolean, envelope, integer, scalar, validate_document


def simulate(phone, *, period_ms=100, seed=1, distance_mm=180, noise_mm=10, missing_imu=False,
             drop_every=0, duplicate_every=0, reorder_window=1):
    session = validate_document(phone, "phone_telemetry")
    start, end = session.get("start_ms"), session.get("end_ms")
    if start is None or end is None:
        raise ValueError("simulation requires a phone session with both time boundaries")
    integer(period_ms, "period_ms", 1)
    integer(seed, "seed")
    integer(drop_every, "drop_every")
    integer(duplicate_every, "duplicate_every")
    integer(reorder_window, "reorder_window", 1)
    distance_mm, noise_mm = scalar(distance_mm, "distance_mm"), scalar(noise_mm, "noise_mm")
    if not 0 <= noise_mm <= distance_mm or distance_mm + noise_mm > 10000:
        raise ValueError("distance including noise must stay within 0–10000 mm")
    if (end - start) // period_ms + 1 > 100_000:
        raise ValueError("simulation exceeds 100,000 scheduled packets")
    boolean(missing_imu, "missing_imu")
    recipe = repr((start, period_ms, seed, distance_mm, noise_mm, missing_imu))
    boot_id = f"sim-{sha256(recipe.encode()).hexdigest()[:24]}"
    rng = random.Random(seed)
    packets = []
    for sequence, timestamp in enumerate(range(start, end + 1, period_ms), 1):
        packet = {
            "schema_version": VERSION, "session_id": session["session_id"],
            "timestamp_ms": timestamp, "uptime_ms": timestamp - start,
            "boot_id": boot_id, "sequence": sequence,
            "distance_mm": round(distance_mm + rng.uniform(-noise_mm, noise_mm)),
            "acceleration_m_s2": None, "acceleration_type": None,
            "angular_velocity_rad_s": None, "frame": "esp32_body",
            "source": "esp32_simulator", "synthetic": True,
        }
        if not missing_imu:
            packet["acceleration_m_s2"] = {axis: rng.uniform(-0.4, 0.4) for axis in "xyz"}
            packet["acceleration_type"] = "linear"
            packet["angular_velocity_rad_s"] = {axis: rng.uniform(-0.15, 0.15) for axis in "xyz"}
        if drop_every and sequence % drop_every == 0:
            continue
        packets.append(packet)
        if duplicate_every and sequence % duplicate_every == 0:
            packets.append(deepcopy(packet))
    readings = [
        packet
        for offset in range(0, len(packets), reorder_window)
        for packet in reversed(packets[offset:offset + reorder_window])
    ]
    return envelope("hardware_telemetry", {**session, "synthetic": True}, readings=readings, cameras=[])
