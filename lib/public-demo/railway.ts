/** Validate the production seed target before SQLite opens or creates any file. */
export function requireRailwayDemoSeed(env: Record<string, string | undefined>) {
  if (env.CIVICSCAN_PUBLIC_DEMO !== "true") {
    throw new Error("Railway seeding requires CIVICSCAN_PUBLIC_DEMO=true.");
  }
  if (env.CIVICSCAN_DB_PATH !== "/data/civicscan.sqlite" || env.RAILWAY_VOLUME_MOUNT_PATH !== "/data") {
    throw new Error("Keep the Railway volume mounted at /data and set CIVICSCAN_DB_PATH=/data/civicscan.sqlite.");
  }
}
