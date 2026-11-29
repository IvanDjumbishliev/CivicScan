// Isolated in-memory database: must be set before the first call to repository() below.
process.env.CIVICSCAN_DB_PATH = ":memory:";

import { expect, it, vi } from "vitest";
import { repository } from "@/lib/database";
import { makeReport, now } from "@/lib/database/observations";
import { demoAssumptions, estimateImpact } from "@/lib/impact";
import { commands } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

const url = "http://10.0.0.5:3000/api/devices/alert";
const alert = async (deviceId: string) => {
  const response = await serve(() => commands.deviceAlert(new Request(`${url}?deviceId=${deviceId}`)));
  return { status: response.status, body: (await response.json()) as { hole?: boolean } };
};

function saveReport(sessionId: string, category: "pothole" | "other", ageMs: number) {
  const db = repository();
  const report = makeReport(
    {
      mode: "demo", title: "x", description: "x", category, severity: { level: "low", confidence: 0.5, explanation: "x" },
      assumptions: demoAssumptions, location: null, sessionId, captureId: null,
    },
    "image-analysis",
    { candidate: false, image: { detected: true, category, confidence: 0.9, severity: { level: "low", confidence: 0.5, explanation: "x" }, explanation: "x" }, synchronization: null },
  );
  report.createdAt = new Date(Date.now() - ageMs).toISOString();
  report.impact = estimateImpact(demoAssumptions, "low");
  db.save("report", report.id, report.mode, report);
}

it("reports no alert for a device with no active session", async () => {
  const db = repository();
  db.save("device", "dev-no-session", "demo", { id: "dev-no-session", name: "x", mode: "demo", seenAt: now(), uptimeMs: null, capabilities: null });
  expect(await alert("dev-no-session")).toEqual({ status: 200, body: { hole: false } });
});

it("404s for an unregistered device", async () => {
  expect((await alert("never-registered")).status).toBe(404);
});

it("alerts for a recent pothole report on the device's active session, not for other categories or sessions", async () => {
  const db = repository();
  db.save("device", "dev-hole", "demo", { id: "dev-hole", name: "x", mode: "demo", seenAt: now(), uptimeMs: null, capabilities: null });
  db.save("session", "s-hole", "dev-hole", { id: "s-hole", mode: "demo", deviceId: "dev-hole", cameraAllowed: true, startedAt: now(), stoppedAt: null });
  db.save("session", "s-other", "dev-other", { id: "s-other", mode: "demo", deviceId: "dev-other", cameraAllowed: true, startedAt: now(), stoppedAt: null });

  expect(await alert("dev-hole")).toEqual({ status: 200, body: { hole: false } });

  saveReport("s-other", "pothole", 1000); // a pothole, but on a different session - must not count
  expect(await alert("dev-hole")).toEqual({ status: 200, body: { hole: false } });

  saveReport("s-hole", "other", 1000); // this session, but not a pothole
  expect(await alert("dev-hole")).toEqual({ status: 200, body: { hole: false } });

  saveReport("s-hole", "pothole", 1000); // this session, a pothole, recent
  expect(await alert("dev-hole")).toEqual({ status: 200, body: { hole: true } });
});

it("stops alerting once the pothole report falls outside the alert window", async () => {
  const db = repository();
  db.save("device", "dev-stale", "demo", { id: "dev-stale", name: "x", mode: "demo", seenAt: now(), uptimeMs: null, capabilities: null });
  db.save("session", "s-stale", "dev-stale", { id: "s-stale", mode: "demo", deviceId: "dev-stale", cameraAllowed: true, startedAt: now(), stoppedAt: null });

  saveReport("s-stale", "pothole", 60000); // far older than the 8 s alert window
  expect(await alert("dev-stale")).toEqual({ status: 200, body: { hole: false } });
});

it("raises the alert as soon as the quick YOLO check sees a pothole, before any report", async () => {
  const { quickCheckDevicePhoto } = await import("@/lib/validation/commands");
  const { default: sharp } = await import("sharp");
  const jpeg = new Uint8Array(await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 150, g: 150, b: 150 } } }).jpeg().toBuffer());
  const yolo = (detections: unknown[]) => vi.fn(async () => new Response(JSON.stringify({ elapsedMs: 50, imageWidthPx: 64, imageHeightPx: 48, detections })));
  const pothole = { model: "pothole", class: "pothole", confidence: 0.71, boxNormalized: [0.2, 0.5, 0.4, 0.7] };
  const db = repository();
  db.save("device", "dev-quick", "demo", { id: "dev-quick", name: "x", mode: "demo", seenAt: now(), uptimeMs: null, capabilities: null });
  db.save("session", "s-quick", "dev-quick", { id: "s-quick", mode: "demo", deviceId: "dev-quick", cameraAllowed: true, startedAt: now(), stoppedAt: null });
  db.save("capture", "c-quick", "s-quick", { id: "c-quick", sessionId: "s-quick", deviceId: "dev-quick", timestamp: null, receivedAt: now(), bytes: jpeg.length });
  db.saveImage("c-quick", jpeg);
  process.env.CIVICSCAN_YOLO_URL = "http://yolo.test";
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  expect(await quickCheckDevicePhoto("c-quick", "s-quick", yolo([{ ...pothole, confidence: 0.4 }]))).toBe(false);
  expect(await alert("dev-quick")).toEqual({ status: 200, body: { hole: false } });
  expect(await quickCheckDevicePhoto("c-quick", "s-quick", yolo([pothole]))).toBe(true);
  expect(await alert("dev-quick")).toEqual({ status: 200, body: { hole: true } });
  delete process.env.CIVICSCAN_YOLO_URL;
  expect(await quickCheckDevicePhoto("c-quick", "s-quick", yolo([pothole]))).toBe(false);
});
