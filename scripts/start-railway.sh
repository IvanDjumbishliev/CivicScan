#!/bin/sh
set -eu

if [ "${CIVICSCAN_PUBLIC_DEMO:-}" != "true" ]; then
  echo "Railway startup requires CIVICSCAN_PUBLIC_DEMO=true." >&2
  exit 1
fi
if [ "${CIVICSCAN_DB_PATH:-}" != "/data/civicscan.sqlite" ] ||
   [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != "/data" ] || [ ! -w /data ]; then
  echo "Attach a writable Railway volume at /data and set CIVICSCAN_DB_PATH=/data/civicscan.sqlite." >&2
  exit 1
fi

node --import tsx scripts/seed-demo.ts
exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}"
