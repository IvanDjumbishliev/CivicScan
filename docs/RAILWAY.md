# CivicScan on Railway

Use a separate Railway service for the read-only public demo and keep the field demo on the existing private local app. The public site includes the map, report details, Human Impact calculations and labeled synthetic procurement examples. The public API blocks session and device reads, record changes, GPS intake, image upload, image retrieval and analysis. The scanner redirects to the dashboard in public mode.

## Set up the service

1. Once the branch is reviewed and published, connect the GitHub repository to a Railway service and select `feat/cloud-deployment`. Use the repository root and the tracked Dockerfile. Leave the start-command override empty so the image runs its checked startup script.
2. Attach a **new volume** at `/data` and keep the service at one replica. The image uses Node 22. The startup script checks the volume mount, seeds SQLite at runtime, then binds Next.js to `0.0.0.0` on Railway's injected `PORT`. Railway checks `/api/health` before marking it ready.
3. Set the following service variables. Keep `PORT`, `RAILWAY_VOLUME_MOUNT_PATH`, and `RAILWAY_ENVIRONMENT_ID` managed by Railway. Leave device tokens, Ollama host settings and AI keys unset.

```dotenv
CIVICSCAN_PUBLIC_DEMO=true
CIVICSCAN_DB_PATH=/data/civicscan.sqlite
CIVICSCAN_OLLAMA_MODEL=
```

4. When ready to deploy, use **Settings → Networking → Public Networking → Generate Domain**, or attach a custom domain. Railway supplies HTTPS. Use that service's stable HTTPS URL for the QR code after the checks below pass. Retain the service and its domain across redeployments.

[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) · [Volumes](https://docs.railway.com/volumes) · [HTTPS domains](https://docs.railway.com/networking/public-networking)

## Seed safely

Startup runs the same seed implementation as `npm run seed:demo`. It inserts six canonical synthetic reports under a separate scope in a SQLite transaction. Stable IDs make it safe to start repeatedly. Only the trusted fixture values are served in public mode. The existing SQLite schema, including JPEG BLOB storage, is shared with the app and requires no migration.

A fresh Railway volume starts empty. Keep local SQLite files, private GPS recordings, capture photos, and local environment files on the private machine. The Docker build only copies the application, its configuration and the bundled synthetic image. Leave the Railway start command in charge of seeding. Volumes are unavailable during image build and pre-deploy commands. [Railway volumes](https://docs.railway.com/volumes#volume-availability)

## Verify before printing

Set `DEMO_URL` to the actual HTTPS domain and check:

```sh
DEMO_URL=https://your-service.up.railway.app
curl -fsS "$DEMO_URL/api/health"
curl -fsS "$DEMO_URL/api/reports?mode=demo"
curl -s -o /dev/null -w '%{http_code}\n' "$DEMO_URL/api/reports?mode=live"
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$DEMO_URL/api/sessions"
curl -s -o /dev/null -w '%{http_code}\n' "$DEMO_URL/api/captures/any-id"
```

Expect health OK, six synthetic reports, and three `403` statuses. On a phone, open the dashboard, select a map marker, toggle the procurement layer, and visit Reports to inspect a time-loss estimate. Confirm the read-only banner and synthetic labels. Open the final URL from the phone's camera before printing the QR code.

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

## Roll back

From Railway's Deployments tab, select **Rollback** on a previously verified public-demo deployment. Recheck service variables, the `/data` mount, the domain, and the `403` responses before sharing the URL. If no verified public-demo deployment is available, disable public networking until the service is safe again. Keep the demo volume attached. Redeploying or rolling back the app image does not serve as a database backup. [Railway rollback guide](https://docs.railway.com/deployments/deployment-actions#rollback)

## Private field demo

Run `npm run dev` on the local machine with `CIVICSCAN_PUBLIC_DEMO=false` and the existing local database path. Keep the handset's verified ADB reverse or a private HTTPS setup for GPS. With `CIVICSCAN_OLLAMA_MODEL` empty, private photo analysis uses the existing pixel heuristic. Set a local model only on the private machine if you want Ollama. The public deployment never needs an Ollama listener or device token.
