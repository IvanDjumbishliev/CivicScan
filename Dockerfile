FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY next.config.mjs tsconfig.json postcss.config.mjs tailwind.config.ts eslint.config.mjs ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY public/demo-evidence.jpg ./public/demo-evidence.jpg
COPY scripts/env.ts scripts/seed-demo.ts scripts/start-railway.sh ./scripts/
RUN npm run build
ENV NODE_ENV=production
# Verify the runtime loader and seed imports without opening or initializing SQLite.
RUN node --import tsx --input-type=module -e "await import('./scripts/env.ts'); await import('./lib/database/index.ts'); await import('./lib/public-demo/reports.ts')"
CMD ["sh", "scripts/start-railway.sh"]
