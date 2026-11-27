# Architecture

A phone creates a scan session and optionally assigns a registered device. The ESP32 polls for its session, posts heartbeats and telemetry, and uploads a JPEG when the configured distance trigger fires and the session has allowed device photos. The phone sends GPS fixes after permission and can upload an explicitly selected photo. The browser simulator and CLI share an API client and generate synthetic inputs through those same ingestion routes.

The shared Zod contract lives in `lib/contracts`. Each route validates input and calls a service using the typed repository interface. SQLite stores indexed JSON records and JPEG BLOBs. Session assignment, telemetry deduplication, image metadata and bytes, and report updates use transactions. Replace the repository implementation and make calls asynchronous when moving to a networked database. The application is designed for one persistent host.

## Time and location

Samples retain UTC timestamps when available. Firmware also supplies monotonic device uptime, a per-boot ID, and per-boot sequence numbers. The server stores receipt time for telemetry and captures. It rejects clock matches when observation time is more than 30 seconds from receipt and uses the nearest same-session location fix with accuracy of 50 m or better and temporal separation plus a 1-second clock allowance within 5 seconds. That allowance is a configurable heuristic. GPS accuracy, time separation and clock allowance remain visible in the match. Missing timestamps, distant fixes, and poor-quality fixes leave an observation unresolved. Session reads recompute matches so a later-arriving phone fix can be used. Report creation snapshots the evidence available at that point.

## Detection and human impact

The server compares distance to a rolling median, considers available orientation and acceleration, and applies configurable thresholds and a cooldown. Firmware runs a lightweight distance trigger to avoid streaming images. Sensor deviations are candidate evidence. A provider analyzes an image or returns an explicitly synthetic result in Demo mode. Live provider failures return an error. The analysis route combines the image, timing match and any same-reading candidate evidence into a pending review report. It suppresses a repeat capture and nearby recent open analysis reports of the same category when both positions are reasonably accurate. Manual reports can be created independently.

Daily person-minutes equal assumed people per day × delay in seconds ÷ 60. Annual totals multiply by affected days per year. A person-day is 24 hours, and a person-year is 365 days of cumulative time. Priority combines normalized physical severity (45%), annual time lost (35%, saturated at 73,000 person-minutes), and accessibility impact (20%). Impact confidence is communicated separately. These assumptions do not measure real traffic or biological life expectancy.

Demo and live reports use separate API scopes and UI modes. The SQLite volume retains both. This is a small trusted-team MVP. Before multi-user or municipal use, add real access controls, scoped device identities, retention and deletion, throughput limits, audit history, and durable indexing for larger datasets. Native apps, Bluetooth, custom models, external GPS, and municipal administration are future extensions.
