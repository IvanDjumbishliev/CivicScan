// Isolated in-memory database: must be set before the first call to repository() below,
// which lib/validation/commands.ts makes lazily and then caches for the rest of this file.
process.env.CIVICSCAN_DB_PATH = ":memory:";

import { afterEach, expect, it } from "vitest";
import { commands } from "@/lib/validation/commands";
import { requireSameOrigin } from "@/lib/validation/http";
import { serve } from "@/lib/validation/http";

const url = "http://10.0.0.5:3000/api/reports";
const request = (headers: Record<string, string> = {}) => new Request(url, { headers });

afterEach(() => {
  delete process.env.CIVICSCAN_DEVICE_TOKEN;
});

it("lets a request with neither Origin nor Referer through: scripts, curl and the ESP32 send none", () => {
  expect(() => requireSameOrigin(request())).not.toThrow();
});

it("accepts a same-origin Origin or Referer, from any scheme/host the request itself used", () => {
  expect(() => requireSameOrigin(request({ origin: "http://10.0.0.5:3000" }))).not.toThrow();
  expect(() => requireSameOrigin(request({ referer: "http://10.0.0.5:3000/scan" }))).not.toThrow();
});

it("accepts the public https origin forwarded by a tunnel or proxy, but not a different site", () => {
  const tunnel = { host: "civic.trycloudflare.com", "x-forwarded-proto": "https" };
  expect(() => requireSameOrigin(request({ ...tunnel, origin: "https://civic.trycloudflare.com" }))).not.toThrow();
  expect(() => requireSameOrigin(request({ ...tunnel, origin: "https://evil.example" }))).toThrow(/not allowed/);
  expect(() => requireSameOrigin(request({ ...tunnel, origin: "http://civic.trycloudflare.com" }))).toThrow(/not allowed/);
});

it("rejects a cross-site Origin or Referer, and an Origin that fails to parse as a URL", () => {
  expect(() => requireSameOrigin(request({ origin: "http://evil.example" }))).toThrow(/not allowed/);
  expect(() => requireSameOrigin(request({ referer: "http://evil.example/csrf.html" }))).toThrow(/not allowed/);
  expect(() => requireSameOrigin(request({ origin: "not a url" }))).toThrow(/not allowed/);
  // Same host, different port or scheme must not pass.
  expect(() => requireSameOrigin(request({ origin: "http://10.0.0.5:4000" }))).toThrow();
  expect(() => requireSameOrigin(request({ origin: "https://10.0.0.5:3000" }))).toThrow();
});

const reportInput = {
  mode: "demo" as const, title: "QA", description: "QA", category: "other" as const,
  severity: { level: "low" as const, confidence: 0.5, explanation: "qa" },
  assumptions: { peoplePerDay: 1, delaySeconds: 1, daysPerYear: 1, accessibility: 0.1, confidence: 0.1 },
};

it("blocks createReport (and other state-changing commands) from a foreign site, end to end", async () => {
  const foreign = new Request(url, {
    method: "POST", headers: { "content-type": "application/json", origin: "http://evil.example" },
    body: JSON.stringify(reportInput),
  });
  const response = await serve(() => commands.createReport(foreign));
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("cross_origin");
});

it("still allows createReport with no Origin/Referer (the app's own fetch calls, and scripts)", async () => {
  const same = new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reportInput) });
  const response = await serve(() => commands.createReport(same));
  expect(response.status).toBe(201);
});

it("still allows createReport with a matching same-origin Origin header", async () => {
  const same = new Request(url, {
    method: "POST", headers: { "content-type": "application/json", origin: "http://10.0.0.5:3000" },
    body: JSON.stringify(reportInput),
  });
  const response = await serve(() => commands.createReport(same));
  expect(response.status).toBe(201);
});
