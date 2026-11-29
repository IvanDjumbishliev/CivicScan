import { POST as login } from "@/app/api/operator/login/route";
import { POST as logout } from "@/app/api/operator/logout/route";
import { createOperatorToken, operatorConfig, validOperatorToken } from "@/lib/operator/auth";
import { readFile } from "node:fs/promises";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { POST as analyze } from "@/app/api/analyze/route";
import { POST as upload } from "@/app/api/captures/route";
import { GET as capture } from "@/app/api/captures/[id]/route";
import { GET as activeSession } from "@/app/api/devices/active-session/route";
import { POST as heartbeat } from "@/app/api/devices/heartbeat/route";
import { POST as register } from "@/app/api/devices/register/route";
import { POST as uploadLocation } from "@/app/api/locations/route";
import { GET as projects } from "@/app/api/projects/route";
import { GET as reports, POST as addReport } from "@/app/api/reports/route";
import { GET as report, PATCH as editReport } from "@/app/api/reports/[id]/route";
import { POST as createSession } from "@/app/api/sessions/route";
import { GET as session } from "@/app/api/sessions/[id]/route";
import { POST as stopSession } from "@/app/api/sessions/[id]/stop/route";
import { GET as streetContext } from "@/app/api/street-context/route";
import { POST as telemetry } from "@/app/api/telemetry/route";
import { openRepository, repository } from "@/lib/database";
import { projectsResponse } from "@/lib/impact/projects";
import { requireRailwayDemoSeed } from "@/lib/public-demo/railway";
import { publicDemoReports, seedDemo } from "@/lib/public-demo/reports";

vi.mock("@/lib/database", async (importOriginal) => {
  const database = await importOriginal<typeof import("@/lib/database")>();
  const memory = database.openRepository(":memory:");
  return { ...database, repository: vi.fn(() => memory) };
});

const db = repository();
const publicId = "public-burgas-003";
const privateId = "private-record";
const timestamp = "2026-11-28T12:00:00.000Z";
const privateText = "Private field notes";
const privateLocation = { latitude: 42.987654, longitude: 27.123456, accuracyM: 2 };
const request = (path: string, method = "GET") => new Request(`http://localhost${path}`, { method });
const context = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(() => {
  seedDemo(db, false);
  seedDemo(db, true);
  const fixture = publicDemoReports(db).find(({ id }) => id === publicId)!;
  db.save("report", privateId, "live", { ...fixture, id: privateId, title: privateText, mode: "live", source: "manual", location: privateLocation });
  db.save("report", "unreviewed-demo", "demo", { ...fixture, id: "unreviewed-demo", title: privateText, location: privateLocation });
  db.save("report", publicId, "public-demo", { ...fixture, title: privateText, location: privateLocation, captureId: "private-capture" });
  db.save("session", "private-session", "", { id: "private-session", mode: "live", deviceId: null, cameraAllowed: false, startedAt: timestamp, stoppedAt: null });
  db.save("location", "private-location", "private-session", { ...privateLocation, timestamp, sessionId: "private-session" });
  db.saveImage("private-capture", Uint8Array.of(255, 216, 255, 217));
});

beforeEach(() => {
  vi.stubEnv("CIVICSCAN_PUBLIC_DEMO", "true");
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", undefined);
  vi.stubEnv("CIVICSCAN_OPERATOR_SECRET", undefined);
  vi.stubEnv("CIVICSCAN_OPERATOR_SESSION_KEY", undefined);
  vi.stubEnv("CIVICSCAN_PUBLIC_ORIGIN", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("allows only canonical synthetic reports and no attached evidence even if the database contains private data", async () => {
  const response = await reports(request("/api/reports?mode=demo"));
  expect(response.status).toBe(200);
  const { reports: items } = await response.json();
  expect(items).toHaveLength(6);
  expect(items.every((item: { mode: string; source: string; captureId: string | null }) => item.mode === "demo" && item.source === "synthetic" && item.captureId === null)).toBe(true);
  const detail = await (await report(request("/api/reports/" + publicId), context(publicId))).json();
  expect(detail.report).toMatchObject({ title: "Broken paving on Aleksandrovska", location: { latitude: 42.4992, longitude: 27.4715 }, captureId: null, evidence: null });
  for (const id of [privateId, "unreviewed-demo", "burgas-003"]) {
    expect((await report(request("/api/reports/" + id), context(id))).status).toBe(404);
  }
  expect((await reports(request("/api/reports?mode=live"))).status).toBe(403);
  expect((await health()).status).toBe(200);
});

it("rejects all public mutations before parsing input and blocks session and JPEG access", async () => {
  const attempts = [
    analyze(request("/api/analyze", "POST")), upload(request("/api/captures", "POST")),
    capture(request("/api/captures/private-capture"), context("private-capture")),
    activeSession(request("/api/devices/active-session?deviceId=dev")),
    register(request("/api/devices/register", "POST")), heartbeat(request("/api/devices/heartbeat", "POST")),
    uploadLocation(request("/api/locations", "POST")), telemetry(request("/api/telemetry", "POST")),
    addReport(request("/api/reports", "POST")),
    editReport(request("/api/reports/" + publicId, "PATCH"), context(publicId)),
    createSession(request("/api/sessions", "POST")),
    session(request("/api/sessions/private-session"), context("private-session")),
    stopSession(request("/api/sessions/private-session/stop", "POST"), context("private-session")),
  ];
  for (const response of await Promise.all(attempts)) {
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: { code: "public_demo_read_only" } });
  }
  expect(db.get("session", "private-session")?.stoppedAt).toBeNull();
});

it("supplies labeled procurement only for fixture IDs and ignores caller-supplied GPS", async () => {
  const fetch = vi.fn().mockRejectedValue(new Error("No lookup expected"));
  vi.stubGlobal("fetch", fetch);
  const query = `?near=${publicId}:1.25,2.75&near=${privateId}:42.987654,27.123456`;
  const response = projectsResponse.parse(await (await projects(request("/api/projects" + query))).json());
  expect(response).toMatchObject({
    status: "ready",
    source: { name: "Synthetic procurement examples" },
    streets: [{ reportId: publicId }],
    projects: [{ title: expect.stringContaining("Synthetic example"), matchedReportIds: [publicId], location: { latitude: 42.4992, longitude: 27.4715 } }],
  });
  const nearbyResponse = await streetContext(request("/api/street-context?near=private-record:42.987654,27.123456"));
  expect(nearbyResponse.status).toBe(202);
  expect(await nearbyResponse.json()).toMatchObject({ status: "pending" });
  expect(fetch).not.toHaveBeenCalled();
});

it("seeds idempotently under a separate scope", () => {
  const before = db.list("report");
  seedDemo(db, true);
  seedDemo(db, true);
  seedDemo(db, false);
  expect(db.list("report")).toEqual(before);
  expect(db.list("report", "public-demo")).toHaveLength(6);
  expect(db.list("report", "live")).toHaveLength(1);
});

it("keeps Railway read-only when the explicit switch is missing", async () => {
  vi.stubEnv("CIVICSCAN_PUBLIC_DEMO", undefined);
  vi.stubEnv("RAILWAY_ENVIRONMENT_ID", "railway-test");
  expect((await createSession(request("/api/sessions", "POST"))).status).toBe(403);
});

it("keeps private local GPS, capture reads and live reports accessible as before", async () => {
  vi.stubEnv("CIVICSCAN_PUBLIC_DEMO", "false");
  const res = await reports(request("/api/reports?mode=live"));
  expect(await res.json()).toMatchObject({ reports: [{ id: privateId, title: privateText }] });
  const data = await (await session(request("/api/sessions/private-session"), context("private-session"))).json();
  expect(data).toMatchObject({ location: privateLocation });
  expect((await capture(request("/api/captures/private-capture"), context("private-capture"))).status).toBe(200);
});

it("reports public readiness only after the fixture transaction has run", async () => {
  const empty = openRepository(":memory:");
  vi.mocked(repository).mockReturnValueOnce(empty);
  const pending = await health();
  expect(pending.status).toBe(503);
  expect(await pending.json()).toMatchObject({ error: { code: "public_demo_seed_missing" } });
  seedDemo(empty, true);
  seedDemo(empty, true);
  vi.mocked(repository).mockReturnValueOnce(empty);
  const ready = await health();
  expect(ready.status).toBe(200);
  expect(publicDemoReports(empty)).toHaveLength(6);
});

it("requires the explicit public mode and mounted path for the Railway seed", () => {
  const valid = {
    CIVICSCAN_PUBLIC_DEMO: "true",
    CIVICSCAN_DB_PATH: "/data/civicscan.sqlite",
    RAILWAY_VOLUME_MOUNT_PATH: "/data",
  };
  expect(() => requireRailwayDemoSeed(valid)).not.toThrow();
  expect(() => requireRailwayDemoSeed({ ...valid, CIVICSCAN_PUBLIC_DEMO: "false" })).toThrow("CIVICSCAN_PUBLIC_DEMO=true");
  expect(() => requireRailwayDemoSeed({ ...valid, RAILWAY_VOLUME_MOUNT_PATH: undefined })).toThrow("mounted at /data");
  expect(() => requireRailwayDemoSeed({ ...valid, CIVICSCAN_DB_PATH: "data/civicscan.sqlite" })).toThrow("/data/civicscan.sqlite");
});

it("guides an authorized local user from an unregistered board to phone-only GPS and pixel analysis", async () => {
  vi.stubEnv("CIVICSCAN_PUBLIC_DEMO", "false");
  vi.stubEnv("CIVICSCAN_ANALYSIS_ENABLED", "true");
  vi.stubEnv("CIVICSCAN_OLLAMA_MODEL", "");
  const fetch = vi.fn().mockRejectedValue(new Error("No provider request expected"));
  vi.stubGlobal("fetch", fetch);
  const post = (path: string, payload: unknown) => new Request(`http://localhost${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });

  const missing = await createSession(post("/api/sessions", { mode: "live", deviceId: "civicscan-001" }));
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({ error: {
    code: "not_found", message: expect.stringMatching(/not registered on this server.*clear Device ID/i),
  } });

  const result = await createSession(post("/api/sessions", { mode: "live" }));
  expect(result.status).toBe(201);
  const { session: { id } } = await result.json();
  const time = new Date().toISOString();
  expect((await uploadLocation(post("/api/locations", { ...privateLocation, timestamp: time, sessionId: id }))).status).toBe(201);

  const form = new FormData();
  const jpeg = new Uint8Array(await readFile("public/demo-evidence.jpg"));
  form.set("image", new Blob([jpeg], { type: "image/jpeg" }), "demo-evidence.jpg");
  form.set("sessionId", id);
  form.set("timestamp", time);
  const uploaded = await upload(new Request("http://localhost/api/captures", { method: "POST", body: form }));
  expect(uploaded.status).toBe(201);
  const { capture: photo } = await uploaded.json();
  expect(photo.location).toMatchObject({ sample: privateLocation });
  const analyzed = await analyze(post("/api/analyze", { captureId: photo.id }));
  expect([200, 201]).toContain(analyzed.status);
  expect(await analyzed.json()).toMatchObject({ analysis: { explanation: expect.stringContaining("Prototype pixel heuristic") } });
  expect(fetch).not.toHaveBeenCalled();
  expect((await stopSession(post(`/api/sessions/${id}/stop`, {}), context(id))).status).toBe(200);
});

const origin = "https://demo.example.test";
const operatorSecret = "operator-test-secret-not-for-production";
const deviceToken = "device-test-token-not-for-production";

function configureOperator() {
  vi.stubEnv("CIVICSCAN_PUBLIC_ORIGIN", origin);
  vi.stubEnv("CIVICSCAN_OPERATOR_SECRET", operatorSecret);
  vi.stubEnv("CIVICSCAN_OPERATOR_SESSION_KEY", "session-test-key-not-for-production");
  vi.stubEnv("CIVICSCAN_DEVICE_TOKEN", deviceToken);
}

function loginRequest(secret: string, from = origin) {
  return new Request(origin + "/api/operator/login", {
    method: "POST", headers: { Origin: from },
    body: new URLSearchParams({ secret }),
  });
}

it("fails closed without configuration and issues a secure, expiring cookie only after correct same-origin credentials", async () => {
  expect((await login(loginRequest(operatorSecret))).status).toBe(403);
  configureOperator();
  expect((await login(loginRequest(operatorSecret, "https://other.example"))).status).toBe(403);
  const good = await login(loginRequest(operatorSecret));
  expect(good.status).toBe(303);
  expect(good.headers.get("location")).toBe("/scan");
  expect(good.headers.get("set-cookie")).toMatch(/^__Host-civicscan-operator=.*; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Strict$/);
  const config = operatorConfig()!;
  const now = Date.now();
  const token = createOperatorToken(config, now);
  expect(validOperatorToken(token, now)).toBe(true);
  expect(validOperatorToken(token + "x", now)).toBe(false);
  expect(validOperatorToken(token, now + 8 * 60 * 60 * 1000)).toBe(false);
  vi.stubEnv("CIVICSCAN_OPERATOR_SECRET", deviceToken);
  expect(operatorConfig()).toBeNull();
});

it("keeps device traffic and operator sessions separate while supporting live GPS and JPEGs", async () => {
  configureOperator();
  const signedIn = await login(loginRequest(operatorSecret));
  const cookie = signedIn.headers.get("set-cookie")!.split(";")[0];
  const credentials = { Authorization: `Bearer ${deviceToken}` };
  const operator = { cookie, Origin: origin };
  const post = (path: string, payload: unknown, credentials: Record<string, string>) => new Request(origin + path, {
    method: "POST", headers: { ...credentials, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const get = (path: string, credentials: Record<string, string>) => new Request(origin + path, { headers: credentials });
  expect((await reports(get("/api/reports?mode=live", credentials))).status).toBe(403);
  expect((await reports(get("/api/reports?mode=live", operator))).status).toBe(200);
  expect((await capture(get("/api/captures/private-capture", credentials), context("private-capture"))).status).toBe(403);
  expect((await capture(get("/api/captures/private-capture", operator), context("private-capture"))).status).toBe(200);
  expect((await createSession(post("/api/sessions", { mode: "live" }, credentials))).status).toBe(403);
  expect((await createSession(post("/api/sessions", { mode: "live" }, { ...operator, Origin: "https://other.example" }))).status).toBe(403);

  const deviceId = "board-live";
  const device = { id: deviceId, name: "Test board", mode: "live" };
  expect((await register(post("/api/devices/register", device, operator))).status).toBe(401);
  expect((await register(post("/api/devices/register", { ...device, mode: "demo" }, credentials))).status).toBe(403);
  expect((await register(post("/api/devices/register", device, credentials))).status).toBe(201);
  expect((await heartbeat(post("/api/devices/heartbeat", { deviceId, uptimeMs: 10, capabilities: { camera: true, distance: true, motion: false } }, credentials))).status).toBe(200);
  const live = await createSession(post("/api/sessions", { mode: "live", deviceId, cameraAllowed: true }, operator));
  expect(live.status).toBe(201);
  const { session: { id } } = await live.json();
  const active = await activeSession(get(`/api/devices/active-session?deviceId=${deviceId}`, credentials));
  expect(await active.json()).toMatchObject({ session: { id } });
  const time = new Date().toISOString();
  expect((await uploadLocation(post("/api/locations", { ...privateLocation, timestamp: time, sessionId: id }, operator))).status).toBe(201);
  const readings = [{ sequence: 1, uptimeMs: 30, timestamp: time, distanceMm: 200, accelerationMps2: null, angularVelocityRadS: null }];
  const packet = await telemetry(post("/api/telemetry", { schemaVersion: 1, deviceId, sessionId: id, readings }, credentials));
  expect(await packet.json()).toMatchObject({ accepted: 1, latest: { location: null } });

  const image = new Uint8Array(await readFile("public/demo-evidence.jpg"));
  const uploadFor = (withDevice: boolean, headers: Record<string, string>) => {
    const form = new FormData();
    form.set("image", new Blob([image], { type: "image/jpeg" }), "sample.jpg");
    form.set("sessionId", id);
    form.set("timestamp", time);
    if (withDevice) form.set("deviceId", deviceId);
    return upload(new Request(origin + "/api/captures", { method: "POST", headers, body: form }));
  };
  expect((await uploadFor(false, credentials)).status).toBe(403);
  expect((await uploadFor(true, {})).status).toBe(403);
  const photo = await uploadFor(true, credentials);
  expect(photo.status).toBe(201);
  expect(await photo.json()).toMatchObject({ capture: { location: null } });
  expect((await uploadFor(false, operator)).status).toBe(201);
  const details = await session(get(`/api/sessions/${id}`, operator), context(id));
  expect(await details.json()).toMatchObject({ location: privateLocation, latest: { location: { sample: privateLocation } } });
  expect((await stopSession(post(`/api/sessions/${id}/stop`, {}, credentials), context(id))).status).toBe(403);
  expect((await stopSession(post(`/api/sessions/${id}/stop`, {}, operator), context(id))).status).toBe(200);
  const signedOut = await logout(post("/api/operator/logout", {}, operator));
  expect(signedOut.headers.get("set-cookie")).toContain("Max-Age=0");
});

it("applies a persistent login limit and releases it after the window", async () => {
  configureOperator();
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    for (let i = 0; i < 10; i++) {
      const attempt = await login(loginRequest("wrong"));
      expect(attempt.status).toBe(303);
      expect(attempt.headers.get("set-cookie")).toBeNull();
    }
    const blocked = await login(loginRequest(operatorSecret));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("600");
    clock.mockReturnValue(now + 601_000);
    expect((await login(loginRequest(operatorSecret))).headers.get("set-cookie")).toContain("HttpOnly");
  } finally {
    clock.mockRestore();
  }
});
