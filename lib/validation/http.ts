import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
/**
 * Blocks a browser acting across sites: a form or script on another page that submits to this
 * server. Checked against the request's own URL, so it works from any address this server is
 * reached at. A request with neither header (a script, curl, or the ESP32 firmware, which sends
 * neither) is let through: this guards the browser-CSRF threat model, not scripted API access,
 * which the device token and this app's lack of accounts do not try to stop either.
 */
export function requireSameOrigin(request: Request) {
  const site = request.headers.get("origin") ?? refererOrigin(request.headers.get("referer"));
  if (site === null) return;
  const own = new URL(request.url);
  let actual: URL;
  try { actual = new URL(site); }
  catch { throw new HttpError(403, "cross_origin", "Request origin is not allowed"); }
  // Behind an HTTPS tunnel or proxy (e.g. Cloudflare), the app itself is reached over plain http on
  // localhost, so also accept the public scheme and host the proxy forwards. A cross-site page cannot
  // set these headers without a CORS preflight, which this server never grants.
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim() ?? request.headers.get("host");
  const allowed = [`${own.protocol}//${own.host}`];
  if (forwardedProto && forwardedHost) allowed.push(`${forwardedProto}://${forwardedHost}`);
  if (!allowed.includes(`${actual.protocol}//${actual.host}`)) {
    throw new HttpError(403, "cross_origin", "Request origin is not allowed");
  }
}
function refererOrigin(referer: string | null): string | null {
  if (!referer) return null;
  try {
    const url = new URL(referer);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}
export function requireDevice(request: Request, mode: "demo" | "live") {
  if (mode === "demo") return;
  const token = process.env.CIVICSCAN_DEVICE_TOKEN;
  if (!token) throw new HttpError(503, "device_auth_unconfigured", "Live device ingestion requires CIVICSCAN_DEVICE_TOKEN");
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new HttpError(401, "unauthorized", "Invalid device token");
}
export function required<T>(value: T | null, resource: string): T {
  if (value === null) throw new HttpError(404, "not_found", `${resource} not found`);
  return value;
}
export async function readBody(request: Request, maxBytes: number) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > maxBytes) throw new HttpError(413, "too_large", "Request exceeds the configured size limit");
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader) {
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > maxBytes) {
          void reader.cancel().catch(() => {});
          throw new HttpError(413, "too_large", "Request exceeds the configured size limit");
        }
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  return Buffer.concat(chunks, bytes);
}
export async function json<T>(request: Request, schema: z.ZodType<T>) {
  const body = await readBody(request, 128 * 1024);
  let value: unknown;
  try { value = JSON.parse(body.toString("utf8")); }
  catch { throw new HttpError(400, "invalid_json", "Expected a JSON request body"); }
  return schema.parse(value);
}
export async function serve(work: () => Response | Promise<Response>) {
  try { return await work(); }
  catch (error) {
    if (error instanceof HttpError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    if (error instanceof z.ZodError) return Response.json({ error: { code: "validation", message: "Request failed validation", issues: error.issues.map(({ path, message }) => ({ path: path.join("."), message })) } }, { status: 400 });
    console.error(error);
    return Response.json({ error: { code: "internal", message: "Unexpected service error" } }, { status: 500 });
  }
}
export function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}
