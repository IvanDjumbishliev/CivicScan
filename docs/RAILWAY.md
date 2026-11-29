# CivicScan on Railway

The same Railway service hosts a read-only jury experience and a signed-in operator workspace. Visitors see canonical synthetic Burgas reports, impact estimates and procurement examples. Operator sessions can scan and review private reports, GPS and photos. Devices authenticate separately. Keep the existing private local app for ADB and local Ollama.

## Configure the existing service

Keep the existing service, [public HTTPS domain](https://civicscan-production.up.railway.app), and persistent volume. The production service should build the reviewed `feat/cloud-deployment` revision from the repository root with the tracked Dockerfile and `railway.json`. Set the following on this service:

```dotenv
CIVICSCAN_PUBLIC_DEMO=true
CIVICSCAN_DB_PATH=/data/civicscan.sqlite
CIVICSCAN_OLLAMA_MODEL=
CIVICSCAN_ANALYSIS_ENABLED=true
CIVICSCAN_PUBLIC_ORIGIN=https://civicscan-production.up.railway.app
CIVICSCAN_OPERATOR_SECRET=<independent-random-operator-secret>
CIVICSCAN_OPERATOR_SESSION_KEY=<independent-random-cookie-signing-key>
CIVICSCAN_DEVICE_TOKEN=<independent-random-device-token>
```

Generate the three secrets separately with `openssl rand -hex 32`. Enter them in Railway service variables. Give operators only the operator secret, give trusted ESP32 boards only the device token, and keep the session key on the server. The public origin must be the exact HTTPS origin without a trailing slash. Missing operator configuration leaves the hosted site read-only and disables cloud device access. [Railway service variables](https://docs.railway.com/variables)

Confirm the existing volume's mount path is `/data` and the service has one replica. Keep `PORT` (currently 8080), `RAILWAY_VOLUME_MOUNT_PATH`, and `RAILWAY_ENVIRONMENT_ID` managed by Railway. Use separate device tokens for the hosted and local instances. Keep Ollama host settings on the private demo machine. Railway uses the labeled pixel heuristic locally in its container. The tracked start command is `sh scripts/start-railway.sh`. If Dashboard settings override the start command, remove the override or set it to that exact value. A plain `npm start` skips initialization. The script seeds the mounted volume, then binds Next.js to `0.0.0.0:$PORT`. Public app health waits for all six fixtures.

[Railway start commands](https://docs.railway.com/deployments/start-command) · [Railway volumes](https://docs.railway.com/volumes)

## Initialize at runtime

The normal deploy seeds automatically. To inspect or repeat initialization in an already running container built from this branch, open an authorized SSH session to the existing production service. Select or link the correct project, service and environment first.

```sh
railway ssh
```

Inside the service container:

```sh
cd /app
node --version
test -f scripts/seed-demo.ts
node --import tsx --input-type=module -e "await import('./scripts/env.ts'); await import('./lib/public-demo/reports.ts')"
node --import tsx scripts/seed-demo.ts --railway
```

Expect `Read-only public demo ready (6 synthetic reports).` The command refuses a missing public-mode flag, a different database path, or a missing `/data` mount. The fixture transaction is idempotent and uses the existing schema, including JPEG BLOB storage. Runtime includes the seed sources and the `tsx` loader. The image build verifies those imports without opening SQLite. If the existing container lacks the script or loader, deploy the reviewed image before running the command. `railway run` runs commands on your own machine. Run the seed in the container so it uses the mounted volume, and keep private databases and GPS recordings on the local machine. [Railway SSH](https://docs.railway.com/cli/ssh) · [Runtime volume availability](https://docs.railway.com/volumes#volume-availability)

## Verify before printing

Set `DEMO_URL` to the actual HTTPS domain and check:

```sh
DEMO_URL=https://civicscan-production.up.railway.app
curl -fsS "$DEMO_URL/api/health"
curl -fsS "$DEMO_URL/api/reports?mode=demo"
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$DEMO_URL/scan"
curl -s -o /dev/null -w '%{http_code}\n' "$DEMO_URL/api/reports?mode=live"
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$DEMO_URL/api/sessions"
curl -s -o /dev/null -w '%{http_code}\n' "$DEMO_URL/api/captures/any-id"
```

Expect health OK, six synthetic reports, a `307` redirect from `/scan` to `/operator` when configured (otherwise `/dashboard`), and three `403` statuses. A `200` from the live-report endpoint or scanner page means the running deployment still needs review. On a phone, open the dashboard, select a map marker, toggle the procurement layer, and visit Reports to inspect a time-loss estimate. Confirm the read-only banner and synthetic labels. Open the final URL from the phone's camera before printing the QR code.

Optional container check on a machine with Docker:

```sh
docker build -t civicscan-public-demo .
docker volume create civicscan-public-demo-check
docker run --rm -p 127.0.0.1:3300:3300 \
  --mount source=civicscan-public-demo-check,target=/data \
  -e PORT=3300 -e RAILWAY_VOLUME_MOUNT_PATH=/data \
  -e CIVICSCAN_PUBLIC_DEMO=true -e CIVICSCAN_DB_PATH=/data/civicscan.sqlite \
  -e CIVICSCAN_OLLAMA_MODEL= civicscan-public-demo
```

Use `DEMO_URL=http://127.0.0.1:3300` for the checks. Stop the container and repeat the same run with the same volume to check idempotency.

## Redeploy or roll back

To pick up the reviewed revision and service settings, deploy it through the existing GitHub-connected service. Check the deployment logs for the six-report seed message. Railway **Restart** reuses the current image. **Redeploy** rebuilds the selected deployment's existing source, so check the displayed commit when applying this branch.

Roll back only to a deployment that passed the public read-only checks. Check its restored variables, the `/data` mount, the current domain, and the `403` responses before sharing the URL. Preserve the service, volume and domain. If no verified public-demo deployment is available, pause public use while correcting the deployment. [Railway rollback guide](https://docs.railway.com/deployments/deployment-actions#rollback)

## Private field demo

Run `npm run dev` on the local machine with `CIVICSCAN_PUBLIC_DEMO=false` and the existing local database path. Keep the handset's verified ADB reverse or a private HTTPS setup for GPS. With `CIVICSCAN_OLLAMA_MODEL` empty, private photo analysis uses the existing pixel heuristic. Set a local model only on the private machine if you want Ollama. The Railway deployment uses its own device token for trusted boards and runs the pixel heuristic without an Ollama listener. If a laptop hosting local Ollama is off, that service is unavailable.

## Operator sign-in

Open [Operator access](https://civicscan-production.up.railway.app/operator) and enter the operator secret. Sign-in redirects to **Scan**. Leave Device ID blank for a phone-only scan, or enter the registered board ID and opt in to camera captures. Grant location permission and use **Reports** for private results. The dashboard remains the public preview. Sign out at `/operator` on a shared device.

The signed session cookie expires after eight hours and uses HttpOnly, Secure and SameSite=Strict. The server checks the configured origin for operator writes. The deployment allows ten failed sign-ins per ten-minute window across the service. A temporary lockout applies to all operators. Sign-out clears that browser's cookie. Rotate the operator secret or signing key to invalidate issued cookies. ESP32 bearer authentication cannot sign in or read operator data.

## ESP32 HTTPS verification

Keep firmware settings in ignored `firmware/esp32-cam/include/secrets.h`. Set:

- `CIVIC_WIFI_SSID` and `CIVIC_WIFI_PASSWORD` for the board's network.
- `CIVIC_API_URL="https://civicscan-production.up.railway.app"` with the DNS hostname and no trailing slash.
- `CIVIC_DEVICE_ID="civicscan-001"` or the ID you will enter in the scanner.
- `CIVIC_DEVICE_TOKEN` to the hosted Railway device token.
- `CIVIC_ROOT_CA` to a trusted root CA PEM for the hostname, as a C++ raw string such as `R"PEM(...certificate...)PEM"`.

Firmware uses `WiFiClientSecure::setCACert`. Keep certificate and hostname verification enabled. Allow NTP on the board's network because TLS checks certificate dates and server synchronization uses UTC.

1. Flash on USB, then monitor with `pio device monitor`. Confirm Wi-Fi and a successful registration. A `401` points to the device token. A `403` can indicate disabled hosted operator configuration.
2. Check heartbeat and active session discovery. Cloud registration status is independent of local registration. The browser scanner should show the board connected after you start an assigned scan. Before assignment the device's active-session response should contain `session:null`.
3. Sign in on the phone, grant GPS, enter the same device ID, opt in to camera photos, and start. Trigger one capture with the mounted board at a safe test location. Check that telemetry and the JPEG arrive and that the operator can inspect the image and run analysis.
4. Confirm matched GPS in the operator view. Phone fixes must be within the same session, at most 50 m accuracy, and at most four seconds from capture once the one-second uncertainty allowance is applied. UTC capture time more than 30 seconds from server receipt stays unresolved. Verify NTP on both devices if matching fails.
5. Stop the scan and confirm polling becomes idle. In a signed-out window verify public browsing, rejected writes, and rejected raw capture and private-report reads.

On November 29, 2026 the public domain negotiated TLS 1.2 with `ECDHE-ECDSA-AES128-GCM-SHA256` and a chain reaching ISRG Root X2. The chain can change. Recheck the chain before preparing the board, and use the trusted root for the hostname you configure. [Let's Encrypt trust chains](https://letsencrypt.org/certificates/)

```sh
host=civicscan-production.up.railway.app
openssl s_client -tls1_2 -groups P-256 -cipher ECDHE-ECDSA-AES128-GCM-SHA256 \
  -CAfile /etc/ssl/certs/ISRG_Root_X2.pem -no-CApath -no-CAstore \
  -connect "$host:443" -servername "$host" -verify_hostname "$host" \
  -verify_return_error -brief </dev/null
```
