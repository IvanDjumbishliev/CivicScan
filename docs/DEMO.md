# Demo walkthrough

1. Run `npm ci`, `npm run seed:demo` and `npm run dev`.
2. Open the city dashboard. Choose a severity or category, select a colored marker, and show the report's priority and impact. If tiles are blocked, the local schematic and list remain available.
3. Open Scan in Demo mode. Leave the device ID blank and start. The browser simulator submits GPS and batches of ten readings. After the second batch, show the distance candidate, the synchronized location, the labeled synthetic JPEG and the pending demo analysis report.
4. Stop the scan. Submit a manual observation with the demo location, optionally attaching the latest image. Open the saved report.
5. Change affected people per day from 200 to 100 with a 30-second delay and 365 affected days. The annual total changes from 36,500 to 18,250 person-minutes. Mark the report Reviewed and return to the dashboard to find it on the map.
6. Switch to Live and show the separate report scope. The demo can now continue without hardware or credentials.

For independent integration, run `npm run simulate:device` and assign `civicscan-demo` in the scan form. Run `npm run test:smoke` against the local server to exercise page loads, API ingestion, JPEGs, deduplication, matching and persistence. Use a scratch database for the smoke test. The seeded demo can be restored in a clean database by rerunning `npm run seed:demo`.

The submission deadline is Sunday, November 29, 2026 at 12:45 p.m. Europe/Sofia.
