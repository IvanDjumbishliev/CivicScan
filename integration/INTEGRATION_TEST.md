# Verification summary

The automated suite passed 21 tests. The CLI inspection, import, simulation, merge, and CSV export also passed end to end with an Android-shaped synthetic fixture. The fixture uses synthetic coordinates and metadata.

| Synthetic run measure | Result |
| --- | --- |
| Session duration | 2,700 ms, with end inferred from the orientation sample |
| Input samples | 3 GPS, 3 linear acceleration, 1 total acceleration, 1 gyroscope, 1 gravity, 1 orientation, 0 annotations |
| Pre-session GPS | 1 excluded from matching |
| Packet delivery | 28 received, 7 duplicates removed, 21 observations |
| GPS matches | 20 of 21 (95.2%), 1 unmatched |
| GPS time differences | −1,000 to +600 ms, median absolute 300 ms |
| GPS quality | 7 low-confidence matches, median reported accuracy 6 m |
| Phone acceleration fallback | 3 of 21 (14.3%), 18 unmatched, median absolute delta 41 ms |
| CSV export | 21 data rows |

## Actual Android recording

Inspected the user-supplied ZIP and ran the full CLI pipeline with a 100 ms synthetic ESP32 stream and hardware IMU disabled. The Android samples retained their real-source flags. The hardware packets and merged observations were marked synthetic.

| Real recording and simulator measure | Result |
| --- | --- |
| Session duration | 30,820 ms from metadata start to inferred sensor end |
| Normalized input | 933 linear acceleration, 934 total acceleration, 933 gravity, 1,492 gyroscope, 26 GPS |
| Supplemental input | 933 orientation, 934 uncalibrated gyroscope, 1,492 uncalibrated accelerometer, 0 annotations |
| Pre-session GPS | 1 excluded from matching, 25 eligible |
| Sampling intervals | Varied in the raw nanosecond timestamps of GPS, accelerometer, and gyroscope |
| Packet delivery | 309 simulated observations |
| GPS matches | 249 of 309 (80.6%), 60 unmatched |
| GPS time differences | −963 to +1,000 ms, median absolute 254 ms |
| GPS quality | 92 low-confidence matches, median reported accuracy 11.63 m |
| Phone acceleration fallback | 307 of 309 (99.4%), 2 unmatched |
| Acceleration time differences | −16 to +42 ms, median absolute 8 ms |
| CSV export | 309 data rows |

Repeated the actual-recording pipeline after the pre-integration review and obtained the same counts and matching results. Checked that the actual device ID and device name were absent from the generated exports and that matched GPS fixes were within the session bounds. The raw ZIP and private outputs are Git-ignored. Reproduce the run using [README.md](README.md).
