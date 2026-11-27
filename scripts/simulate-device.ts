import "./env";
import { setTimeout as delay } from "node:timers/promises";
import { activeSessionResponse, sessionResponse } from "../lib/contracts";
import { api, body } from "../lib/contracts/client";
import { demoClient } from "../lib/sensors/demo-client";

async function main() {
  const base = (process.env.CIVICSCAN_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  const deviceId = process.env.CIVICSCAN_SIM_DEVICE || "civicscan-demo";
  const client = demoClient(base, deviceId);
  await client.register();
  await client.heartbeat();
  let stopping = false;
  process.once("SIGINT", () => { stopping = true; });
  process.once("SIGTERM", () => { stopping = true; });

  const active = () => api(`${base}/api/devices/active-session?deviceId=${encodeURIComponent(deviceId)}`, activeSessionResponse);
  const own = process.argv.includes("--start")
    ? (await api(`${base}/api/sessions`, sessionResponse, body({ mode: "demo", deviceId }))).session
    : null;
  console.log(own ? `Started demo session ${own.id}` : `Waiting for a demo scan assigned to ${deviceId}`);
  try {
    while (!stopping) {
      try {
        await client.heartbeat();
        const { session } = await active();
        if (own && session?.id !== own.id) break;
        if (session) {
          const result = await client.tick(session);
          console.log(`${session.id}: accepted ${result.telemetry.accepted} readings${result.capture ? " and uploaded demo evidence" : ""}`);
        }
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
      }
      await delay(1000);
    }
  } finally {
    if (own) await api(`${base}/api/sessions/${own.id}/stop`, sessionResponse, body({}));
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
