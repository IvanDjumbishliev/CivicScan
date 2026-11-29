# CivicScan web app (Next.js). Builds the backend, the dashboard/scan/reports pages, and the
# sensor-simulator/seed scripts. Does NOT include the ESP32-CAM firmware (firmware/esp32-cam/,
# built on the host with PlatformIO - see that folder's README.md) or the Python integration
# toolkit (integration/, plain Python, no container needed - see integration/README.md).
#
# Quick start for a new teammate (from the repository root):
#   cp .env.example .env.local        # then fill in a value for CIVICSCAN_DEVICE_TOKEN
#   docker compose up
#   open http://localhost:3000
#
# docker-compose.yml targets the "dev" stage below and bind-mounts the repo, so edits on your
# machine take effect without rebuilding the image (same as running "npm run dev" directly).
# The "runtime" stage is for an actual deployment; see README.md's hosting section for the rest
# of that checklist (HTTPS reverse proxy, access restriction, not storing the SQLite file on an
# ephemeral filesystem).

# Node 22.13+ is required (package.json "engines"): this project uses node:sqlite, which only
# exists from that version on. Pin a specific digest if you want this build to be fully
# reproducible; a floating tag is used here for simplicity.
FROM node:22-slim AS base
WORKDIR /app
# node:sqlite is still an experimental module; this only silences Node's startup warning about
# it, it does not change behavior.
ENV NODE_NO_WARNINGS=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ---- Development: used by docker-compose.yml, source is bind-mounted over this ----
FROM deps AS dev
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]

# ---- Production build ----
FROM deps AS build
COPY . .
RUN npm run build

# ---- Production runtime: only the standalone server output, not the full node_modules tree ----
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
# CIVICSCAN_DB_PATH (see .env.example) should point inside a mounted volume, so the database
# survives a container restart or image rebuild - this directory is not a volume by itself.
RUN mkdir -p /app/data
EXPOSE 3000
CMD ["node", "server.js"]
