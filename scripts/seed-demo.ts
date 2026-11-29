import "./env";
import { accessSync, constants } from "node:fs";
import { repository } from "../lib/database";
import { publicDemoEnabled } from "../lib/public-demo/mode";
import { requireRailwayDemoSeed } from "../lib/public-demo/railway";
import { publicDemoReports, seedDemo } from "../lib/public-demo/reports";

try {
  if (process.argv.includes("--railway") || process.env.RAILWAY_ENVIRONMENT_ID) {
    requireRailwayDemoSeed(process.env);
    accessSync("/data", constants.W_OK);
  }
  const publicDemo = publicDemoEnabled();
  const db = repository();
  seedDemo(db, publicDemo);
  console.log(publicDemo ? `Read-only public demo ready (${publicDemoReports(db).length} synthetic reports).` : "Burgas demo reports ready.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Demo seed failed.");
  process.exitCode = 1;
}
