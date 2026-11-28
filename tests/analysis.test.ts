import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as appHealth } from "@/app/api/health/route";
import { GET as aiHealth } from "@/app/api/health/ai/route";
import { demoProvider, liveProvider } from "@/lib/analysis";

const enabled = { CIVICSCAN_ANALYSIS_ENABLED: "true" };
const jpeg = Uint8Array.of(255, 216, 255, 217);
const result = {
  detected: true, category: "pothole", confidence: 0.8,
  severity: { level: "moderate", confidence: 0.7, explanation: "Visible surface damage." },
  explanation: "A depression is visible in the pavement.",
};
const response = (content: unknown) => Response.json({ choices: [{ message: { content } }] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function mockFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("analysis providers", () => {
  it("uses Ollama by default, encodes the JPEG, and requests the existing schema", async () => {
    const fetch = mockFetch().mockResolvedValue(response(JSON.stringify({ ...result, distanceMm: 999, peoplePerDay: 400 })));
    expect(await liveProvider({ ...enabled, OPENAI_API_KEY: "unused" }).analyze(jpeg)).toEqual(result);

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      model: "gemma3:4b", stream: false, temperature: 0,
      response_format: { type: "json_schema", json_schema: { schema: {
        required: ["detected", "category", "confidence", "severity", "explanation"],
      } } },
    });
    expect(body.messages[1].content[1]).toEqual({
      type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/2Q==" },
    });
  });

  it("uses explicit OpenAI configuration and preserves its JSON-mode request", async () => {
    const fetch = mockFetch().mockResolvedValue(response(JSON.stringify(result)));
    const provider = liveProvider({ ...enabled, AI_PROVIDER: "openai", OPENAI_API_KEY: "test-token", CIVICSCAN_OPENAI_MODEL: "custom-model" });
    expect(await provider.analyze(jpeg)).toEqual(result);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "custom-model", response_format: { type: "json_object" },
    });
  });

  it("fails closed for invalid configuration, disabled analysis or a missing OpenAI key", () => {
    const fetch = mockFetch();
    for (const config of [
      {},
      { ...enabled, AI_PROVIDER: "other" },
      { ...enabled, AI_PROVIDER: "openai" },
      { ...enabled, AI_TIMEOUT_SECONDS: "-1" },
      { ...enabled, OLLAMA_BASE_URL: "ftp://localhost/v1" },
    ]) {
      expect(() => liveProvider(config)).toThrow(expect.objectContaining({ status: 503, code: "analysis_unconfigured" }));
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps demo analysis independent of the selected live provider", async () => {
    const fetch = mockFetch();
    expect(await demoProvider.analyze(jpeg)).toMatchObject({ detected: true, explanation: expect.stringContaining("demo fixture") });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a missing Ollama service without retrying against OpenAI", async () => {
    const fetch = mockFetch().mockRejectedValue(new TypeError("connection refused"));
    const provider = liveProvider({ ...enabled, OPENAI_API_KEY: "unused" });
    await expect(provider.analyze(jpeg)).rejects.toMatchObject({ status: 503, code: "analysis_unavailable" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports a missing model during analysis and health checks", async () => {
    mockFetch().mockImplementation(async () => new Response(null, { status: 404 }));
    const provider = liveProvider(enabled);
    for (const action of [() => provider.analyze(jpeg), () => provider.health()]) {
      await expect(action()).rejects.toMatchObject({ status: 503, code: "analysis_model_unavailable" });
    }
  });

  it("checks the configured model without sending a photo or running inference", async () => {
    const fetch = mockFetch().mockResolvedValue(Response.json({ id: "example:4b" }));
    const provider = liveProvider({ ...enabled, OLLAMA_BASE_URL: "http://ollama:11434/v1/", OLLAMA_MODEL: "example:4b" });
    expect(await provider.health()).toEqual({ status: "ok", provider: "ollama", model: "example:4b" });
    expect(fetch).toHaveBeenCalledWith("http://ollama:11434/v1/models/example%3A4b", expect.objectContaining({ method: "GET", body: undefined }));
  });

  it("keeps the existing app health response available when AI health fails", async () => {
    vi.stubEnv("CIVICSCAN_ANALYSIS_ENABLED", "true");
    vi.stubEnv("AI_PROVIDER", "ollama");
    mockFetch().mockRejectedValue(new TypeError("connection refused"));

    const ai = await aiHealth();
    expect(ai.status).toBe(503);
    expect(await ai.json()).toMatchObject({ error: { code: "analysis_unavailable" } });
    const app = await appHealth();
    expect(app.status).toBe(200);
    expect(await app.json()).toEqual({ status: "ok", schemaVersion: 1 });
  });

  it("reports a timeout even if response headers arrived before the deadline", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    mockFetch().mockResolvedValue(Object.assign(new Response(), {
      async json() {
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      },
    }));
    const provider = liveProvider({ ...enabled, AI_TIMEOUT_SECONDS: "13" });
    await expect(provider.analyze(jpeg)).rejects.toMatchObject({ status: 504, code: "analysis_timeout" });
    expect(timeout).toHaveBeenCalledWith(13000);
  });

  it.each([
    () => new Response("broken upstream JSON"),
    () => Response.json({ choices: [] }),
    () => response("not JSON"),
    () => response(JSON.stringify({ ...result, confidence: "0.99" })),
    () => response(JSON.stringify({ ...result, severity: { ...result.severity, level: "extreme" } })),
  ])("rejects invalid provider responses without accepting coerced fields", async (makeResponse) => {
    mockFetch().mockResolvedValue(makeResponse());
    await expect(liveProvider(enabled).analyze(jpeg)).rejects.toMatchObject({ status: 502, code: "analysis_invalid_response" });
  });
});
