import { analysisResult, type AnalysisResult } from "@/lib/contracts";
import { HttpError } from "@/lib/validation/http";
import { analyzePixels } from "./heuristic";
import { analyzeWithOllama, ollamaConfig } from "./ollama";
import type { TactileRegion } from "./tactile";
import { combineWithYolo, detectWithYolo, summarizeYolo, yoloConfig, type YoloConfig, type YoloSummary } from "./yolo";

/** tactile: paving recognised by YOLO above its threshold, with where it is in the photo; null if not seen or not checked. */
export type ProviderResult = AnalysisResult & { tactile?: { confidence: number; regions: TactileRegion[] } | null };

export interface ImageProvider {
  analyze(jpeg: Uint8Array): Promise<ProviderResult>;
}

export const demoProvider: ImageProvider = {
  async analyze() {
    return {
      detected: true,
      category: "pothole",
      confidence: 0.72,
      severity: { level: "moderate", confidence: 0.62, explanation: "Synthetic severity assigned to the demo observation." },
      explanation: "Deterministic demo fixture. The image pixels were not analyzed.",
    };
  },
};

/** Separates "no response" from "answered, but not usably" for the server log. */
function describeOllamaFailure(problem: unknown) {
  if (!(problem instanceof Error)) return `Ollama request failed: ${String(problem).slice(0, 200)}`;
  if (problem.name === "TimeoutError") return "Ollama did not respond before the timeout";
  // fetch reports network failures as a TypeError, with the reason in its cause.
  if (problem instanceof TypeError && problem.message === "fetch failed") {
    const code = (problem.cause as { code?: unknown } | undefined)?.code;
    return `Ollama did not respond: connection failed${typeof code === "string" ? ` (${code})` : ""}`;
  }
  return `Ollama gave no usable answer: ${problem.message.replace(/\s+/g, " ").slice(0, 200)}`;
}

/** Never rejects: a failed YOLO check resolves to null and is logged with the time taken. */
async function runYolo(jpeg: Uint8Array, config: YoloConfig, fetcher: typeof fetch): Promise<YoloSummary | null> {
  const startedAt = Date.now();
  try {
    const response = await detectWithYolo(jpeg, config, fetcher);
    const summary = summarizeYolo(response);
    console.info(`[analysis] YOLO answered in ${Date.now() - startedAt} ms (inference ${Math.round(response.elapsedMs)} ms): pothole ${summary.pothole?.confidence ?? "none"}, tactile ${summary.tactile?.confidence ?? "none"}.`);
    return summary;
  } catch (problem) {
    const reason = problem instanceof Error && problem.name === "TimeoutError" ? `no response within ${config.timeoutMs / 1000} s`
      : problem instanceof Error ? problem.message.replace(/\s+/g, " ").slice(0, 200) : String(problem).slice(0, 200);
    console.warn(`[analysis] YOLO check failed after ${Date.now() - startedAt} ms: ${reason}. Using Ollama or the pixel heuristic only.`);
    return null;
  }
}

/**
 * Live analysis runs on this server; no image goes to a cloud service. With CIVICSCAN_OLLAMA_MODEL set,
 * a local Ollama vision model judges the photo. If Ollama is unreachable, slow or returns an invalid
 * answer, the local pixel heuristic answers instead, so analysis never depends on the model being up.
 * With CIVICSCAN_YOLO_URL set, local YOLO detectors (scripts/yolo_service.py) also check for potholes
 * and tactile paving; see lib/analysis/yolo.ts for how the results combine.
 * Set CIVICSCAN_ANALYSIS_ENABLED=false to turn analysis off.
 */
export function liveProvider(fetcher: typeof fetch = fetch): ImageProvider {
  if (process.env.CIVICSCAN_ANALYSIS_ENABLED === "false") {
    throw new HttpError(503, "analysis_unconfigured", "Image analysis is disabled on this server. You can submit a manual report.");
  }
  const ollama = ollamaConfig();
  const yolo = yoloConfig();
  return {
    async analyze(jpeg) {
      let fallback: AnalysisResult;
      let resized: Buffer;
      try {
        const { default: sharp } = await import("sharp");
        const image = sharp(jpeg).rotate().resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true });
        const { data, info } = await image.clone().removeAlpha().raw().toBuffer({ resolveWithObject: true });
        fallback = analysisResult.parse(analyzePixels({ data, width: info.width, height: info.height, channels: 3 }));
        resized = await image.jpeg({ quality: 85 }).toBuffer();
      } catch {
        throw new HttpError(422, "analysis_failed", "The image could not be decoded for local analysis. Retry or submit a manual report.");
      }
      // YOLO runs alongside Ollama; it is off unless CIVICSCAN_YOLO_URL is set.
      const yoloSummary = yolo ? runYolo(new Uint8Array(resized), yolo, fetcher) : null;
      let base = fallback;
      let baseFromOllama = false;
      if (ollama) {
        const startedAt = Date.now();
        console.info(`[analysis] Asking Ollama (${ollama.model}); waiting up to ${ollama.timeoutMs / 1000} s.`);
        try {
          base = await analyzeWithOllama(new Uint8Array(resized), ollama, fetcher);
          baseFromOllama = true;
        } catch (problem) {
          const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
          console.warn(`[analysis] ${describeOllamaFailure(problem)} (model ${ollama.model}, after ${seconds} s). Using the pixel heuristic.`);
          base = analysisResult.parse({ ...fallback, explanation: `${fallback.explanation} (Local AI unavailable; pixel heuristic used.)`.slice(0, 1000) });
        }
      }
      if (!yoloSummary) return base;
      const summary = await yoloSummary;
      const tactile = summary?.tactile ? {
        confidence: summary.tactile.confidence,
        regions: summary.tactiles.slice(0, 20).map((item) => ({ confidence: item.confidence, box: item.boxNormalized, polygon: item.polygonNormalized ?? null })),
      } : null;
      return { ...combineWithYolo(base, summary, baseFromOllama), tactile };
    },
  };
}
