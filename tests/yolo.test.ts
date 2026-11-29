import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveProvider } from "@/lib/analysis";
import { combineWithYolo, detectWithYolo, summarizeYolo, yoloConfig, type YoloResponse } from "@/lib/analysis/yolo";
import type { AnalysisResult } from "@/lib/contracts";

const config = { url: "http://yolo.test", timeoutMs: 1000 };
const full = [0, 0, 1, 1] as [number, number, number, number];
const response = (detections: YoloResponse["detections"]): YoloResponse => ({ elapsedMs: 120, imageWidthPx: 640, imageHeightPx: 480, detections });
const pothole = (confidence: number, box: [number, number, number, number] = [0.1, 0.5, 0.3, 0.7]) => ({ model: "pothole" as const, class: "pothole", confidence, boxNormalized: box });
const tactile = (confidence: number) => ({ model: "tactile" as const, class: "braille", confidence, boxNormalized: full, polygonNormalized: [[0.1, 0.2], [0.9, 0.2], [0.5, 0.9]] as [number, number][] });
const ollamaAnswer = (content: object) => new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }));
const surfaceFinding = { detected: true, category: "damaged-sidewalk", confidence: 0.8, severity: "moderate", explanation: "Raised bumps across the slabs." };

/** Routes requests to a YOLO or Ollama stub by URL. */
function services(yolo: () => Promise<Response>, ollama: () => Promise<Response> = async () => ollamaAnswer({ ...surfaceFinding, detected: false, category: "other", explanation: "The surface looks intact." })) {
  return vi.fn(async (url: string | URL | Request) => (String(url).startsWith("http://yolo.test") ? yolo() : ollama())) as unknown as typeof fetch;
}

async function jpeg() {
  const width = 64, height = 48, data = Buffer.alloc(width * height * 3, 150);
  return new Uint8Array(await sharp(data, { raw: { width, height, channels: 3 } }).jpeg().toBuffer());
}

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  for (const key of ["CIVICSCAN_YOLO_URL", "CIVICSCAN_YOLO_TIMEOUT_MS", "CIVICSCAN_OLLAMA_MODEL"]) delete process.env[key];
  vi.restoreAllMocks();
});

it("is off unless a URL is configured", () => {
  expect(yoloConfig({})).toBeNull();
  expect(yoloConfig({ CIVICSCAN_YOLO_URL: "http://127.0.0.1:8765/", CIVICSCAN_YOLO_TIMEOUT_MS: "5000" })).toEqual({ url: "http://127.0.0.1:8765", timeoutMs: 5000 });
  expect(yoloConfig({ CIVICSCAN_YOLO_URL: "http://127.0.0.1:8765" })?.timeoutMs).toBe(15000);
});

it("posts the JPEG and parses the service response", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(response([pothole(0.62)]))));
  const parsed = await detectWithYolo(new Uint8Array([1, 2, 3]), config, fetcher);
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("http://yolo.test/detect");
  expect(init.headers).toEqual({ "Content-Type": "image/jpeg" });
  expect(parsed.detections[0]).toMatchObject({ model: "pothole", confidence: 0.62 });
});

it("rejects malformed or failed service responses", async () => {
  const bad = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  await expect(detectWithYolo(new Uint8Array([1]), config, bad({ detections: [] }))).rejects.toThrow();
  await expect(detectWithYolo(new Uint8Array([1]), config, bad(response([{ ...pothole(1.7) }])))).rejects.toThrow();
  await expect(detectWithYolo(new Uint8Array([1]), config, bad(response([]), 500))).rejects.toThrow(/500/);
});

it("applies thresholds and ignores pothole boxes lying on tactile paving", () => {
  expect(summarizeYolo(response([pothole(0.49), tactile(0.7)]))).toEqual({ pothole: null, tactile: null, tactiles: [], ignoredOnTactile: 0 });
  const onPaving = summarizeYolo(response([pothole(0.71, [0.2, 0, 1, 1]), tactile(0.9)]));
  expect(onPaving.pothole).toBeNull();
  expect(onPaving.ignoredOnTactile).toBe(1);
  expect(summarizeYolo(response([pothole(0.6), pothole(0.8)])).pothole?.confidence).toBe(0.8);
});

it("a YOLO pothole creates a detection even when Ollama saw nothing, and keeps Ollama's explanation", async () => {
  process.env.CIVICSCAN_YOLO_URL = "http://yolo.test";
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  const result = await liveProvider(services(async () => new Response(JSON.stringify(response([pothole(0.97)]))))).analyze(await jpeg());
  expect(result).toMatchObject({ detected: true, category: "pothole", confidence: 0.85 });
  expect(result.tactile).toBeNull();
  expect(result.explanation).toMatch(/pothole 0\.97.*The surface looks intact/);
});

it("intact tactile paving never produces a reportable result", async () => {
  process.env.CIVICSCAN_YOLO_URL = "http://yolo.test";
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  const yolo = async () => new Response(JSON.stringify(response([tactile(0.94), pothole(0.71, [0.2, 0, 1, 1])])));
  const result = await liveProvider(services(yolo, async () => ollamaAnswer(surfaceFinding))).analyze(await jpeg());
  expect(result.detected).toBe(false);
  expect(result.explanation).toMatch(/Tactile paving recognised \(0\.94.*not a defect.*damage check: unavailable/);
  expect(result.tactile).toEqual({ confidence: 0.94, regions: [{ confidence: 0.94, box: [0, 0, 1, 1], polygon: [[0.1, 0.2], [0.9, 0.2], [0.5, 0.9]] }] });
});

it("falls back to Ollama on a YOLO timeout and never claims no defect", async () => {
  process.env.CIVICSCAN_YOLO_URL = "http://yolo.test";
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  const timeout = async () => { throw new DOMException("timed out", "TimeoutError"); };
  const result = await liveProvider(services(timeout)).analyze(await jpeg());
  expect(result.detected).toBe(false);
  expect(result.explanation).toMatch(/The surface looks intact.*YOLO check unavailable, so this is not a confirmed absence of defects/);
  expect(String(vi.mocked(console.warn).mock.lastCall?.[0])).toMatch(/YOLO check failed after \d+ ms: no response within 15 s/);
});

it("falls back to the pixel heuristic when both YOLO and Ollama fail", async () => {
  process.env.CIVICSCAN_YOLO_URL = "http://yolo.test";
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  const down = async () => { throw new TypeError("fetch failed"); };
  const result = await liveProvider(services(down, down)).analyze(await jpeg());
  expect(result.explanation).toMatch(/pixel heuristic used.*YOLO check unavailable/);
});

it("does not report an obstacle that the base model sees on recognised tactile paving", () => {
  const base: AnalysisResult = { detected: true, category: "accessibility-obstacle", confidence: 0.85, severity: { level: "high", confidence: 0.5, explanation: "x" }, explanation: "Raised circular patterns." };
  const result = combineWithYolo(base, { pothole: null, tactile: tactile(0.94), tactiles: [tactile(0.94)], ignoredOnTactile: 0 }, true);
  expect(result.detected).toBe(false);
  expect(result.explanation).toMatch(/not turned into a report.*Raised circular patterns/);
});
