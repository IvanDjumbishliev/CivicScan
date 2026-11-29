#!/bin/sh
set -eu

node --import tsx scripts/seed-demo.ts --railway
exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}"
