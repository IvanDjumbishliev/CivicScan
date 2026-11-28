"""Validation primitives for the toolkit's versioned JSON exchange."""

import math
import re

VERSION = 1
MAX_MS = (1 << 53) - 1
SENSORS = ("location", "accelerometer", "total_acceleration", "gravity", "gyroscope")
MOTION = {
    "accelerometer": ("acceleration_m_s2", "linear"),
    "total_acceleration": ("acceleration_m_s2", "total"),
    "gravity": ("gravity_m_s2", None),
    "gyroscope": ("angular_velocity_rad_s", None),
}


def decimal_integer(value, name):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,20}", value):
        raise ValueError(f"{name} must be an unsigned decimal integer")
    return int(value)


def integer(value, name, minimum=0):
    if type(value) is not int or not minimum <= value <= MAX_MS:
        raise ValueError(f"{name} must be an integer from {minimum} to {MAX_MS}")
    return value


def scalar(value, name):
    if isinstance(value, bool):
        raise ValueError(f"{name} must be finite")
    try:
        value = float(value)
    except (ValueError, TypeError, OverflowError) as error:
        raise ValueError(f"{name} must be finite") from error
    if not math.isfinite(value):
        raise ValueError(f"{name} must be finite")
    return value


def numeric(value, name):
    if type(value) not in (float, int):
        raise ValueError(f"{name} must be a number")
    return scalar(value, name)


def identifier(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a nonempty string")
    return value


def boolean(value, name):
    if type(value) is not bool:
        raise ValueError(f"{name} must be a boolean")
    return value


def envelope(kind, session, **fields):
    return {"schema_version": VERSION, "kind": kind, "session": session, **fields}


PRIVATE_KEYS = {
    "deviceid", "devicename", "deviceidentifier", "deviceuuid", "hardwareid",
    "serial", "serialnumber", "mac", "macaddress", "bluetoothaddress", "imei",
}


def reject_device_identifiers(document):
    """Keep common device identifiers out of pass-through exchange fields."""
    pending = [document]
    while pending:
        current = pending.pop()
        if isinstance(current, dict):
            for key, value in current.items():
                if re.sub(r"[^a-z0-9]", "", key.lower()) in PRIVATE_KEYS:
                    raise ValueError("exchange data must omit raw device identifiers")
                if isinstance(value, (dict, list)):
                    pending.append(value)
        elif isinstance(current, list):
            pending.extend(value for value in current if isinstance(value, (dict, list)))


def validate_document(document, kind):
    if not isinstance(document, dict) or type(document.get("schema_version")) is not int or document["schema_version"] != VERSION or document.get("kind") != kind:
        raise ValueError(f"expected a version {VERSION} {kind} document")
    reject_device_identifiers(document)
    session = document.get("session")
    if not isinstance(session, dict):
        raise ValueError("session must be an object")
    identifier(session.get("session_id"), "session_id")
    boolean(session.get("synthetic"), "session.synthetic")
    for key in ("start_ms", "end_ms"):
        if session.get(key) is not None:
            integer(session[key], key)
    if session.get("start_ms") is not None and session.get("end_ms") is not None and session["end_ms"] < session["start_ms"]:
        raise ValueError("session end precedes start")
    return session


def objects(value, name):
    if not isinstance(value, list) or any(not isinstance(item, dict) for item in value):
        raise ValueError(f"{name} must be an array of objects")
    return value
