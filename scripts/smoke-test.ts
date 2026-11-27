import "./env";
import assert from "node:assert/strict";
import { activeSessionResponse, analyzeResponse, healthResponse, reportResponse, reportsResponse, sessionDetail, sessionResponse, telemetryResponse } from "../lib/contracts";
import { api, body, uploadJpeg } from "../lib/contracts/client";
import { demoAssumptions } from "../lib/impact";
import { demoClient, randomDemoId } from "../lib/sensors/demo-client";
import { syntheticReading } from "../lib/sensors/simulator";

async function run() {
  const base = (process.env.CIVICSCAN_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  assert.equal((await api(`${base}/api/health`, healthResponse)).status, "ok");
  for (const path of ["/", "/dashboard", "/scan", "/reports"]) {
    assert.equal((await fetch(base + path)).status, 200, path);
  }
  const deviceId = `smoke-${randomDemoId()}`;
  const client = demoClient(base, deviceId);
  await client.register();
  await client.heartbeat();
  const deviceActive = () => api(`${base}/api/devices/active-session?deviceId=${deviceId}`, activeSessionResponse);
  const { session } = await api(`${base}/api/sessions`, sessionResponse, body({ mode: "demo", deviceId }));
  try {
    assert.equal((await deviceActive()).session?.id, session.id);
    const first = await client.tick(session);
    assert.equal(first.telemetry.accepted, 10);
    assert.equal(first.telemetry.latest?.location?.sample.accuracyM, 8);
    assert.equal(first.capture, null);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const second = await client.tick(session);
    assert.equal(second.telemetry.accepted, 10);
    const state = await api(`${base}/api/sessions/${session.id}`, sessionDetail);
    assert.equal(state.candidate?.reading.sequence, 13);
    assert.equal(state.capture?.location?.sample.sessionId, session.id);
    assert.ok(second.capture);
    assert.equal((await fetch(`${base}/api/captures/${second.capture.id}`)).headers.get("content-type"), "image/jpeg");
    assert.ok(second.analysis?.report);
    const repeat = await api(`${base}/api/analyze`, analyzeResponse, body({ captureId: second.capture.id }));
    assert.equal(repeat.report?.id, second.analysis.report.id);

    const transaction = { schemaVersion: 1, deviceId, sessionId: session.id, bootId: randomDemoId(), readings: [syntheticReading(1, 100, new Date().toISOString())] };
    assert.equal((await api(`${base}/api/telemetry`, telemetryResponse, body(transaction))).accepted, 1);
    assert.equal((await api(`${base}/api/telemetry`, telemetryResponse, body(transaction))).accepted, 0);
    const malformed = await fetch(`${base}/api/telemetry`, body({ ...transaction, schemaVersion: 2 }));
    assert.equal(malformed.status, 400);
    const { report } = await api(`${base}/api/reports`, reportResponse, body({
      title: "Integration smoke observation", mode: "demo", sessionId: session.id,
      description: "Synthetic test of manual reporting.", category: "damaged-sidewalk",
      severity: { level: "high", explanation: "Smoke test fixture", confidence: 0.5 },
      assumptions: demoAssumptions, captureId: second.capture.id,
    }));
    assert.equal(report.impact.annual.personMinutes, 36500);
    assert.ok(report.location);
    const { report: updated } = await api(`${base}/api/reports/${report.id}`, reportResponse, body({
      status: "reviewed", assumptions: { ...demoAssumptions, peoplePerDay: 100 },
    }, "PATCH"));
    assert.equal(updated.status, "reviewed");
    assert.equal(updated.impact.annual.personMinutes, 18250);
    assert.equal((await api(`${base}/api/reports/${report.id}`, reportResponse)).report.status, "reviewed");
    assert.ok((await api(`${base}/api/reports?mode=demo`, reportsResponse)).reports.some(({ id }) => id === report.id));
    assert.ok(!(await api(`${base}/api/reports?mode=live`, reportsResponse)).reports.some(({ id }) => id === report.id));
    await assert.rejects(() => uploadJpeg(base, session.id, new Blob(["no JPEG"], { type: "image/jpeg" }), null), /Invalid JPEG/);
  } finally {
    const stopped = await api(`${base}/api/sessions/${session.id}/stop`, sessionResponse, body({}));
    assert.ok(stopped.session.stoppedAt);
  }
  assert.equal((await deviceActive()).session, null);
  console.log("Routes, simulator, GPS matching, JPEG, analysis, persistence, impact edits, mode separation and session stop passed.");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
