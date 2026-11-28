# Proposed integration exchange contract v1

Every JSON document has `schema_version: 1`, `kind`, and a `session` object. Supported document kinds are `phone_telemetry`, `hardware_telemetry`, and `merged_observations`. All shown fields are required in toolkit output unless marked optional. A nullable value represents missing or unresolved data.

## Session

| Field | Type and meaning |
| --- | --- |
| `session_id` | Nonempty string. Use an opaque team-issued identifier across devices. The importer allocates an opaque ID for each import. Pass `--session-id` to retain an existing ID when intentionally re-importing the same session. |
| `start_ms`, `end_ms` | Integer Unix UTC milliseconds or null. Both bounds are inclusive. If both inputs supply a boundary, they must agree. |
| `start_basis` | `metadata`, `inferred_first_sample`, or `unknown`. |
| `end_basis` | `inferred_latest_sensor_sample` or `unknown`. |
| `synthetic` | Boolean. A merged document sets this when any participating data is synthetic. |

All millisecond timestamps are nonnegative integers within the JSON safe integer range. They are capture times already aligned to Unix UTC. `uptime_ms` is monotonic device-relative time. A future adapter must establish a clock mapping before using uptime to generate UTC. The merger preserves null UTC on hardware records and leaves their GPS and phone IMU matches unresolved.

## Phone telemetry

`streams` contains arrays for `location`, `accelerometer`, `total_acceleration`, `gravity`, and `gyroscope`. `metadata` retains only allowed platform and standardization values, each nullable. `file_counts` counts rows for supported archive members. `missing_sensors` identifies absent normalized streams. `pre_session_counts` counts retained pre-session observations by normalized stream. The merger excludes pre-session samples.

| Sample field | Type and meaning |
| --- | --- |
| `session_id` | Matches the envelope session. Legacy exports may omit this per-sample ID. |
| `timestamp_ns` | Original epoch nanoseconds as decimal string. Must agree with the normalized millisecond timestamp. |
| `timestamp_ms` | Integer floor of nanoseconds divided by 1,000,000. |
| `seconds_elapsed` | Source-reported number of seconds or null. Negative values are preserved. |
| `source` | Object with `system: "sensor_logger"`, canonical CSV `file`, and normalized `sensor` name. |
| `synthetic` | Boolean. |
| Location | `latitude_deg`, `longitude_deg` in WGS 84 degrees, `accuracy_m` from horizontal accuracy, and `altitude_m`. Accuracy and altitude may be null. Negative accuracy sentinels become null. |
| Accelerometer | `acceleration_m_s2` x/y/z vector and `acceleration_type: "linear"`. |
| Total acceleration | `acceleration_m_s2` x/y/z vector and `acceleration_type: "total"`. |
| Gravity and gyroscope | `gravity_m_s2` and `angular_velocity_rad_s` x/y/z vectors in their respective streams. |
| `frame` | `wgs84_geodetic`, `phone_android_device`, `phone_ios_device`, or `phone_device_unknown`. |

Sensor Logger names calibrated acceleration without gravity separately from total acceleration on Android. Phone axes follow the recording’s device convention and are not rotated into the ESP32 frame. Use this import path for Android recordings. Non-Android acceleration semantics need separate validation before use. [Sensor Logger units](https://github.com/tszheichoi/awesome-sensor-logger/blob/main/UNITS.md) · [cross-platform frame conventions](https://github.com/tszheichoi/awesome-sensor-logger/blob/main/CROSSPLATFORM.md)

`Metadata.csv` supplies the start as Unix milliseconds. The latest timestamp among supported measurement rows sets the inferred end. Orientation and the two uncalibrated streams contribute times and counts after validating quaternion or axis values. Their measurements remain in the original archive. The inferred end is a session boundary with explicit provenance. Annotation rows contribute counts only. An empty or missing export may have unknown boundaries. Missing normalized CSVs yield empty streams. Invalid rows in supported streams raise an error with the canonical CSV name and row information. Imports stream selected members without extracting them, with limits of 16 MiB and 100,000 rows per supported CSV and 64 MiB total uncompressed.

## ESP32 telemetry and camera metadata

A hardware document has `readings` and `cameras` arrays. Each reading carries `schema_version`, `session_id`, session-scoped `boot_id`, nonnegative `sequence`, nullable `timestamp_ms`, `uptime_ms`, `distance_mm`, `acceleration_m_s2`, `acceleration_type`, `angular_velocity_rad_s`, `frame`, `source`, and boolean `synthetic`. Distance uses millimeters to match the embedded interface. Uptime, distance, and IMU fields may be null. For compatibility, the merge treats omitted nullable packet fields as explicit nulls. Acceleration type is `linear`, `total`, or `unknown` when a vector is present. The simulator uses `esp32_simulator` source and local `esp32_body` axes. A reading’s distance describes a sensor-to-surface range. Simulator delivery faults preserve the values at surviving sequences.

Camera metadata carries `capture_id`, `session_id`, nullable `timestamp_ms`, `source`, and boolean `synthetic`. Optional future fields are `uptime_ms`, `boot_id`, `sequence`, and a storage reference `asset_ref`. Merge passes metadata through. Camera upload, decoding, and image synchronization are outside this toolkit.

## Merged observations

Each observation retains `hardware`, boolean `synthetic`, nullable `gps_match`, nullable `phone_acceleration_match`, and nullable `effective_acceleration`. A match contains the original `sample` and signed `delta_ms`, defined as phone sample time minus hardware capture time. GPS matches also carry `low_confidence`, which is true for unknown horizontal accuracy or accuracy above the configurable threshold, 25 m by default.

The nearest candidate within the inclusive 1,000 ms GPS or 100 ms phone acceleration tolerance wins. GPS ties prefer better recorded accuracy and then the earlier fix. Acceleration ties prefer the earlier sample. One phone sample can match multiple observations. Nearest matching uses integer milliseconds and does not interpolate. Identical hardware retransmissions by `(boot_id, sequence)` are collapsed, with conflicts rejected. Rows are sorted by capture time with unresolved timestamps last.

`effective_acceleration` contains the selected vector, `acceleration_type`, `frame`, `source`, `synthetic` and signed `delta_ms`, zero for hardware. Hardware acceleration wins when present. The phone fallback uses linear acceleration in a known phone device frame. These are per-observation source choices. A downstream analysis must select compatible types and transform frames before combining values across observations. Missing telemetry remains null. The envelope also contains `matching` parameters, aggregate `summary`, and `cameras`.

## Thin adapter and decisions to confirm

The proposed exchange remains independent of the root `data_contract.json` and live REST API. An adapter can translate absolute timestamps to UTC ISO strings for REST or to elapsed milliseconds for the root contract, forward GPS accuracy and null values, map vectors, and tag synthetic telemetry as demo-only. The root proposal expresses gyro output in degrees per second, so convert from radians per second at that boundary. Preserve raw nanoseconds, frames, inference, and source details as integration evidence where the destination lacks those fields.

Confirm canonical session and boot IDs, whether multiple boards can share a session, firmware clock confidence, board mounting axes, acceleration semantics, deployment mode routing, and camera asset storage before wiring up ingestion. Version 1 assumes boot IDs are unique among hardware packets within a session. Strip raw device identifier fields before supplying adapter output. Keep opaque IDs and provenance fields free of identifying text.
