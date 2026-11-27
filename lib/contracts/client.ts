import type { z } from "zod";
import { captureResponse, errorResponse } from ".";

export async function api<T>(path: string, response: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const result = await fetch(path, { ...init, cache: "no-store" });
  const data: unknown = await result.json();
  if (!result.ok) {
    const error = errorResponse.safeParse(data);
    throw new Error(error.success ? error.data.error.message : `Request failed (${result.status})`);
  }
  return response.parse(data);
}
export function body(value: unknown, method = "POST"): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) };
}

export async function uploadJpeg(base: string, sessionId: string, image: Blob, timestamp: string | null, device?: { id: string; bootId: string; sequence: number; uptimeMs: number }) {
  const form = new FormData();
  form.set("sessionId", sessionId);
  form.set("image", image, "evidence.jpg");
  if (timestamp) form.set("timestamp", timestamp);
  if (device) {
    form.set("deviceId", device.id);
    form.set("bootId", device.bootId);
    form.set("sequence", String(device.sequence));
    form.set("uptimeMs", String(device.uptimeMs));
  }
  return (await api(`${base}/api/captures`, captureResponse, { method: "POST", body: form })).capture;
}
