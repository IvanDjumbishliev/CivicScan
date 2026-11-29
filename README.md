# CivicScan

CivicScan combines street-level observations, phone GPS, JPEG evidence, and experimental ESP32-CAM readings. It estimates how much cumulative time people could recover from infrastructure repairs using explicit assumptions about delays and affected people.

## Run locally

Requires Node.js 22.13 or newer and npm. Node's built-in SQLite driver may print an experimental API warning.

```sh
npm ci
npm run seed:demo
npm run dev
```

Open [localhost:3000](http://localhost:3000). The Burgas demo uses synthetic location, sensor, image, and impact data. Demo mode works without hardware, AI credentials, or map tiles. Dependency installation requires npm registry access or a populated cache.

| Page | Workflow |
| --- | --- |
| `/` | Open the scanner or city dashboard |
| `/dashboard` | Map, filter, and rank reports |
| `/scan` | Start a demo or live session, inspect evidence, or file a manual report |
| `/reports` | Search reports, edit impact assumptions, and review or resolve observations |

The scanner starts a built-in simulated device in Demo mode when the device ID is blank. For a separate process, run `npm run simulate:device`, then start a Demo session assigned to `civicscan-demo`. Run `npm run simulate:device -- --start` to create and drive a session from the terminal. Stop the simulator with Ctrl+C.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:smoke
```

Run the smoke test against a running app. It writes labeled synthetic records to the configured SQLite file. For an isolated run, start the server with `CIVICSCAN_DB_PATH=/tmp/civicscan-smoke.sqlite`. Both the CLI and app read `.env.local` when present. See [.env.example](.env.example) for settings.

## Modules

- `app/` and `components/` contain the pages, REST handlers, Leaflet map and offline schematic.
- `lib/` holds the shared contracts, validation, SQLite repository, synchronization, detection, and impact calculations.
- `scripts/` and `tests/` hold synthetic fixtures, the API-based simulator, and verification.
- `firmware/esp32-cam/` holds the PlatformIO project for one AI-Thinker ESP32-CAM.
- `data/` is the default local data directory. Databases and local credentials are ignored by Git.

## Samsung Galaxy A54 GPS over USB

The Galaxy A54 was verified with USB debugging and Android Debug Bridge (ADB). With CivicScan running on the computer at port 3000, connect the phone by USB and accept its debugging prompt. Run:

```sh
adb devices
adb reverse tcp:3000 tcp:3000
```

Confirm the phone appears as `device`. On the phone, open [http://localhost:3000/scan](http://localhost:3000/scan) and allow precise location for the browser. The verified GPS fix was approximately 3 m. Start a scan, refresh while it is active, and check that GPS resumes. Use **Retry GPS** if a fix or upload fails.

## Railway public demo

For a public HTTPS link and QR code, use the [Railway deployment guide](docs/RAILWAY.md). It covers the read-only mode, fresh volume, exact environment variables, verification and rollback. The local hardware workflow uses its own database.

## Live use and hosting

Use the phone while stationary or walking safely. Browser GPS requires HTTPS or localhost. For a trusted lab network, use `npm run dev -- --hostname 0.0.0.0` and point the ESP32 to the host's LAN address. Plain HTTP on a LAN exposes the device token to the network. Configure a strong `CIVICSCAN_DEVICE_TOKEN` for live devices, and prefer HTTPS for field use. Live image analysis is a local pixel heuristic (no external AI service, no API key); it runs only when invoked and can be disabled with `CIVICSCAN_ANALYSIS_ENABLED=false`. Its results are prototype screening, labelled for on-site verification. Optionally set `CIVICSCAN_OLLAMA_MODEL` (e.g. `gemma3:4b`) to have a local [Ollama](https://ollama.com) vision model judge live photos on the same machine; if Ollama is down, slow or answers outside the contract, the pixel heuristic answers instead.

For optional hosting, run `npm run build && npm start` on a persistent Node host behind an HTTPS reverse proxy, mount a writable local volume, and point `CIVICSCAN_DB_PATH` at it. Restrict access to the team through a private network or proxy access controls. Phone/report routes have no user accounts. Do not store the SQLite file on an ephemeral serverless filesystem. Keep live images free of faces and plates and clear unneeded field data according to team policy.

- [Architecture](docs/ARCHITECTURE.md)
- [REST API](docs/API.md)
- [Hardware and wiring](docs/HARDWARE.md)
- [Demo walkthrough](docs/DEMO.md)
- [Team ownership](AGENTS.md)
