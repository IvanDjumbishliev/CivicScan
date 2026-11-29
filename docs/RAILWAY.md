# CivicScan on Railway

Use a separate Railway service for the read-only public demo and keep the field demo on the existing private local app. The public site includes the map, report details, Human Impact calculations and labeled synthetic procurement examples. The public API blocks session and device reads, record changes, GPS intake, image upload, image retrieval and analysis. The scanner redirects to the dashboard in public mode.

## Configure the existing service

Keep the existing service, [public HTTPS domain](https://civicscan-production.up.railway.app), and persistent volume. The production service should build the reviewed `feat/cloud-deployment` revision from the repository root with the tracked Dockerfile and `railway.json`. Set the following on this service:

```dotenv
CIVICSCAN_PUBLIC_DEMO=true
CIVICSCAN_DB_PATH=/data/civicscan.sqlite
CIVICSCAN_OLLAMA_MODEL=
```

Confirm the existing volume's mount path is `/data` and the service has one replica. Keep `PORT` (currently 8080), `RAILWAY_VOLUME_MOUNT_PATH`, and `RAILWAY_ENVIRONMENT_ID` managed by Railway. Keep device tokens and Ollama host settings on the private demo machine. The tracked start command is `sh scripts/start-railway.sh`. If Dashboard settings override the start command, remove the override or set it to that exact value. A plain `npm start` skips initialization. The script seeds the mounted volume, then binds Next.js to `0.0.0.0:$PORT`. Public app health waits for all six fixtures.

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

Expect health OK, six synthetic reports, a `307` redirect from `/scan` to `/dashboard`, and three `403` statuses. A `200` from the live-report endpoint or scanner page means the running deployment still needs review. On a phone, open the dashboard, select a map marker, toggle the procurement layer, and visit Reports to inspect a time-loss estimate. Confirm the read-only banner and synthetic labels. Open the final URL from the phone's camera before printing the QR code.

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

Run `npm run dev` on the local machine with `CIVICSCAN_PUBLIC_DEMO=false` and the existing local database path. Keep the handset's verified ADB reverse or a private HTTPS setup for GPS. With `CIVICSCAN_OLLAMA_MODEL` empty, private photo analysis uses the existing pixel heuristic. Set a local model only on the private machine if you want Ollama. The public deployment never needs an Ollama listener or device token.

### Phone-only and ESP32 HTTPS

On the private backend, leave **Device ID** blank to start a phone-only scan. Open the scanner in a secure context, such as the verified Galaxy A54 ADB reverse connection at `http://localhost:3000/scan` or a trusted private HTTPS hostname. Grant location permission. The device ID must be registered on the same backend if you choose to use an ESP32.

Keep firmware settings in ignored `firmware/esp32-cam/include/secrets.h`. Set:

- `CIVIC_WIFI_SSID` and `CIVIC_WIFI_PASSWORD` for the board's network.
- `CIVIC_API_URL` to the authorized private backend's HTTPS origin. Use its DNS hostname and omit the trailing slash.
- `CIVIC_DEVICE_ID` to the board ID entered in the private scanner.
- `CIVIC_DEVICE_TOKEN` to the value of `CIVICSCAN_DEVICE_TOKEN` on that same private backend.
- `CIVIC_ROOT_CA` to the trusted root CA PEM for the chosen HTTPS hostname, as a C++ raw string such as `R"PEM(...certificate...)PEM"`.

The firmware uses `WiFiClientSecure::setCACert`. Let NTP set the board clock before checking registration, since TLS uses certificate validity dates. Use a root from your trusted CA source and keep certificate and hostname verification enabled. Check serial output for registration and heartbeat responses. The Railway demo domain is read-only, so use the private backend for hardware ingestion.

On November 29, 2026 the public domain negotiated TLS 1.2 with `ECDHE-ECDSA-AES128-GCM-SHA256` and a chain reaching ISRG Root X2. The chain can change. Use the trusted CA for the actual private endpoint you configure. [Let's Encrypt trust chains](https://letsencrypt.org/certificates/)

```sh
host=civicscan-production.up.railway.app
openssl s_client -tls1_2 -groups P-256 -cipher ECDHE-ECDSA-AES128-GCM-SHA256 \
  -CAfile /etc/ssl/certs/ISRG_Root_X2.pem -no-CApath -no-CAstore \
  -connect "$host:443" -servername "$host" -verify_hostname "$host" \
  -verify_return_error -brief </dev/null
```
