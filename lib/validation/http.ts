import { operatorConfig, operatorRequest, secretEquals } from "@/lib/operator/auth";
import { z } from "zod";
import { publicDemoEnabled } from "@/lib/public-demo/mode";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
function validDevice(request: Request) {
  const token = process.env.CIVICSCAN_DEVICE_TOKEN;
  return !!token && secretEquals(request.headers.get("authorization") ?? "", `Bearer ${token}`);
}
export function requireDevice(request: Request, mode: "demo" | "live") {
  if (mode === "demo" && !publicDemoEnabled()) return;
  if (mode === "demo") throw new HttpError(403, "public_demo_read_only", "Cloud devices must use live mode.");
  if (!process.env.CIVICSCAN_DEVICE_TOKEN) throw new HttpError(503, "device_auth_unconfigured", "Live device ingestion requires CIVICSCAN_DEVICE_TOKEN");
  if (!validDevice(request)) throw new HttpError(401, "unauthorized", "Invalid device token");
}

export function requireOperator(request: Request) {
  if (!operatorRequest(request)) throw new HttpError(403, "public_demo_read_only", "Sign in as an operator to use this feature.");
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("origin") !== operatorConfig()?.origin) {
    throw new HttpError(403, "origin_not_allowed", "Use the configured CivicScan HTTPS origin.");
  }
}

type Access = { request: Request; kind: "operator" | "device" | "capture" };
function requireCloudAccess(access?: Access) {
  if (!access || !operatorConfig()) {
    throw new HttpError(403, "public_demo_read_only", "This operation is unavailable in the read-only public demo.");
  }
  if (access.kind === "device" || (access.kind === "capture" && access.request.headers.has("authorization"))) {
    requireDevice(access.request, "live");
  } else {
    requireOperator(access.request);
  }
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
export async function serve(work: () => Response | Promise<Response>, { publicRead = false, access }: { publicRead?: boolean; access?: Access } = {}) {
  try {
    if (!publicRead && publicDemoEnabled()) requireCloudAccess(access);
    return await work();
  }
  catch (error) {
    if (error instanceof HttpError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status, headers: { "Cache-Control": "no-store" } });
    if (error instanceof z.ZodError) return Response.json({ error: { code: "validation", message: "Request failed validation", issues: error.issues.map(({ path, message }) => ({ path: path.join("."), message })) } }, { status: 400 });
    console.error(error);
    return Response.json({ error: { code: "internal", message: "Unexpected service error" } }, { status: 500 });
  }
}
export function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}
