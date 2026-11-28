import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { liveProvider } from "@/lib/analysis";
import { analyzeWithOllama, ollamaConfig } from "@/lib/analysis/ollama";

const config = { url: "http://ollama.test", model: "gemma3:4b", timeoutMs: 1000 };
const reply = (content: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }), { status }));
const answer = { detected: true, category: "pothole", confidence: 0.97, severity: "high", explanation: "A deep hole in the asphalt." };

async function jpeg() {
  const width = 64, height = 48, data = Buffer.alloc(width * height * 3, 150);
  return new Uint8Array(await sharp(data, { raw: { width, height, channels: 3 } }).jpeg().toBuffer());
}

afterEach(() => {
  delete process.env.CIVICSCAN_OLLAMA_MODEL;
  delete process.env.CIVICSCAN_OLLAMA_URL;
  vi.restoreAllMocks();
});

it("is off unless a model is configured and normalizes the URL", () => {
  expect(ollamaConfig({})).toBeNull();
  expect(ollamaConfig({ CIVICSCAN_OLLAMA_MODEL: "gemma3:4b", CIVICSCAN_OLLAMA_URL: "http://host:11434/" })).toEqual({ url: "http://host:11434", model: "gemma3:4b", timeoutMs: 120000 });
});

it("sends the image with a JSON schema and returns a labelled, capped contract result", async () => {
  const fetcher = reply(answer);
  const result = await analyzeWithOllama(new Uint8Array([1, 2, 3]), config, fetcher);
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  const sent = JSON.parse(String(init.body));
  expect(url).toBe("http://ollama.test/api/chat");
  expect(sent).toMatchObject({ model: "gemma3:4b", stream: false, options: { temperature: 0 } });
  expect(sent.format.required).toContain("detected");
  expect(sent.messages[1].images).toEqual(["AQID"]);
  expect(result).toMatchObject({ detected: true, category: "pothole", confidence: 0.85, severity: { level: "high" } });
  expect(result.explanation).toMatch(/gemma3:4b via Ollama.*Verify on site/);
});

it("rejects answers outside the contract, such as a critical severity", async () => {
  await expect(analyzeWithOllama(new Uint8Array([1]), config, reply({ ...answer, severity: "critical" }))).rejects.toThrow();
  await expect(analyzeWithOllama(new Uint8Array([1]), config, reply(answer, 500))).rejects.toThrow(/500/);
});

it("live analysis uses Ollama when configured and falls back to the pixel heuristic when it fails", async () => {
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(await liveProvider(reply(answer)).analyze(await jpeg())).toMatchObject({ detected: true, category: "pothole" });
  const down = vi.fn(async () => { throw new TypeError("fetch failed"); });
  const fallback = await liveProvider(down).analyze(await jpeg());
  expect(fallback.detected).toBe(false);
  expect(fallback.explanation).toMatch(/Local AI unavailable; pixel heuristic used/);
});

it("logs whether Ollama gave no response or an unusable one", async () => {
  process.env.CIVICSCAN_OLLAMA_MODEL = "gemma3:4b";
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const photo = await jpeg();
  const logged = async (fetcher: typeof fetch) => {
    await liveProvider(fetcher).analyze(photo);
    return String(warn.mock.lastCall?.[0]);
  };

  expect(await logged(async () => { throw new DOMException("timed out", "TimeoutError"); })).toMatch(/did not respond before the timeout \(model gemma3:4b, after [\d.]+ s\)/);
  expect(await logged(async () => { throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }); })).toMatch(/did not respond: connection failed \(ECONNREFUSED\)/);
  expect(await logged(reply(answer, 500))).toMatch(/no usable answer: Ollama HTTP 500/);
});
