# REST API

Local base URL is `http://localhost:3000`. Requests use JSON except JPEG upload. IDs contain 1–80 ASCII letters, digits, underscores or hyphens. Send UTC ISO date-times ending in `Z`. Use explicit null for unavailable sensor measurements. The [Zod schemas](../lib/contracts/index.ts) are authoritative and include response envelopes used by the browser and simulator.

| Method and path | Request | Successful response |
| --- | --- | --- |
| GET `/api/health` | — | `{status:"ok",schemaVersion:1}` |
| POST `/api/devices/register` | `{id,name,mode}` | `{device}` (201 new, 200 existing) |
| POST `/api/devices/heartbeat` | `{deviceId,uptimeMs,capabilities:{distance,motion,camera}}` | `{device}` |
| GET `/api/devices/active-session?deviceId=ID` | Device ID | `{session}` with null when idle |
| GET `/api/devices/alert?deviceId=ID` | Device ID | `{hole}`: true if, within the last 8 s, the quick YOLO-only check (about 5 s after upload) or a full-check pothole report found a pothole in a photo from this device's active session |
| POST `/api/sessions` | `{mode,deviceId?,cameraAllowed?}` | `{session}` (201). Device assignment and device camera are optional. Starting a scan for a device that already has one stops the old scan |
| GET `/api/sessions/:id` | Session ID | `{session,device,latest,candidate,capture,location}`; nullable evidence |
| POST `/api/sessions/:id/stop` | Session ID | `{session}`; retry returns the original stop time |
| POST `/api/telemetry` | `{schemaVersion:1,deviceId,sessionId,bootId?,readings}` | `{accepted,latest}`; accepted excludes duplicate sequences |
| POST `/api/locations` | `{sessionId,timestamp,latitude,longitude,accuracyM}` | `{location}` (201) |
| POST `/api/captures` | Multipart fields below | `{capture}` (201) |
| GET `/api/captures/:id` | Capture ID | JPEG bytes |
| POST `/api/analyze` | `{captureId}` | `{analysis,report}` (201 for new report; report may be null) |
| GET `/api/reports?mode=demo\|live` | Mode, defaults to demo | `{reports}` |
| POST `/api/reports` | `{mode,title,description,category,severity,assumptions,location?,sessionId?,captureId?}` | `{report}` (201) |
| GET `/api/reports/:id` | Report ID | `{report}` |
| PATCH `/api/reports/:id` | Any of `title,description,category,severity,assumptions,location,status` | `{report}` with recalculated impact |

Live registration, heartbeat, session lookup, telemetry, and device-sourced JPEG upload require `Authorization: Bearer <CIVICSCAN_DEVICE_TOKEN>`. Begin with registration, heartbeat, then poll active-session. Demo devices use the same API. IDs cannot switch modes. The phone owns session start/stop and location posting. Device capture requires an assigned active session and live consent for device photos. Live device photos are checked automatically on the server, one at a time and in arrival order. A photo nearly identical to the last checked one in the scan (64-bit difference hash, at most 5 bits apart) is skipped, but a photo is still checked at least every 30 s; every skip is logged. Repeated reports of one category within 60 s of one scan are merged.

Multipart requires `image` with type `image/jpeg`, `sessionId`, and optional `timestamp`, `deviceId`, `bootId`, `uptimeMs` and `sequence`. Omit timestamps when unknown. The configured JPEG limit defaults to 1 MiB. Body processing is bounded, and aggregate body limits may also be set at a reverse proxy.

Errors use `{"error":{"code":"validation","message":"Request failed validation","issues":[{"path":"readings.0.sequence","message":"…"}]}}`. Status codes include 400 for invalid input, 401 for device auth, 403 when a session disallows device photos, 404 for missing records, 409 for conflicts or stopped sessions, 413 for size, 415 for media, 502 for live provider failure, and 503 for disabled/unconfigured services.

## Examples

With the app running:

```sh
BASE=http://localhost:3000
curl -fsS "$BASE/api/health"
curl -fsS -H 'Content-Type: application/json' -d '{"id":"civicscan-001","name":"Bench simulator","mode":"demo"}' "$BASE/api/devices/register"
curl -fsS -H 'Content-Type: application/json' -d '{"deviceId":"civicscan-001","uptimeMs":12500,"capabilities":{"distance":true,"motion":false,"camera":true}}' "$BASE/api/devices/heartbeat"
curl -fsS -H 'Content-Type: application/json' -d '{"mode":"demo","deviceId":"civicscan-001"}' "$BASE/api/sessions"
```

Set `SID` to the returned session ID. Use the same recent UTC timestamp for the location and reading when testing a match.

```sh
SID=replace-with-session-id
STAMP=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
curl -fsS "$BASE/api/devices/active-session?deviceId=civicscan-001"
curl -fsS -H 'Content-Type: application/json' -d "{\"sessionId\":\"$SID\",\"timestamp\":\"$STAMP\",\"latitude\":42.5048,\"longitude\":27.4626,\"accuracyM\":8}" "$BASE/api/locations"
curl -fsS -H 'Content-Type: application/json' -d "{\"schemaVersion\":1,\"deviceId\":\"civicscan-001\",\"sessionId\":\"$SID\",\"readings\":[{\"sequence\":1,\"uptimeMs\":12500,\"timestamp\":\"$STAMP\",\"distanceMm\":185,\"accelerationMps2\":null,\"angularVelocityRadS\":null}]}" "$BASE/api/telemetry"
curl -fsS -F "sessionId=$SID" -F "timestamp=$STAMP" -F 'image=@public/demo-evidence.jpg;type=image/jpeg' "$BASE/api/captures"
curl -fsS "$BASE/api/sessions/$SID"
```

Set `CAP` to the uploaded capture ID. The synthetic provider creates a reviewable demo report.

```sh
CAP=replace-with-capture-id
curl -fsS -H 'Content-Type: application/json' -d "{\"captureId\":\"$CAP\"}" "$BASE/api/analyze"
curl -fsS "$BASE/api/devices/alert?deviceId=civicscan-001" # {"hole":true} if that analysis found a pothole
curl -fsS -H 'Content-Type: application/json' -d "{\"mode\":\"demo\",\"sessionId\":\"$SID\",\"title\":\"Uneven walkway\",\"description\":\"Synthetic walkthrough\",\"category\":\"damaged-sidewalk\",\"severity\":{\"level\":\"moderate\",\"confidence\":0.6,\"explanation\":\"Manual estimate\"},\"assumptions\":{\"peoplePerDay\":200,\"delaySeconds\":30,\"daysPerYear\":365,\"accessibility\":0.5,\"confidence\":0.5}}" "$BASE/api/reports"
curl -fsS "$BASE/api/reports?mode=demo"
RID=replace-with-report-id
curl -fsS -X PATCH -H 'Content-Type: application/json' -d '{"status":"reviewed"}' "$BASE/api/reports/$RID"
curl -fsS "$BASE/api/reports/$RID"
curl -fsS -X POST "$BASE/api/sessions/$SID/stop"
```
