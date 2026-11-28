import { analysisResult, type AnalysisResult } from "@/lib/contracts";
import { HttpError } from "@/lib/validation/http";
import { analyzePixels } from "./heuristic";
import { analyzeWithOllama, ollamaConfig } from "./ollama";

export interface ImageProvider {
  analyze(jpeg: Uint8Array): Promise<AnalysisResult>;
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

/**
 * Live analysis runs on this server; no image goes to a cloud service. With CIVICSCAN_OLLAMA_MODEL set,
 * a local Ollama vision model judges the photo. If Ollama is unreachable, slow or returns an invalid
 * answer, the local pixel heuristic answers instead, so analysis never depends on the model being up.
 * Set CIVICSCAN_ANALYSIS_ENABLED=false to turn analysis off.
 */
export function liveProvider(fetcher: typeof fetch = fetch): ImageProvider {
  if (process.env.CIVICSCAN_ANALYSIS_ENABLED === "false") {
    throw new HttpError(503, "analysis_unconfigured", "Image analysis is disabled on this server. You can submit a manual report.");
  }
  const ollama = ollamaConfig();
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
      if (!ollama) return fallback;
      try {
        return await analyzeWithOllama(new Uint8Array(resized), ollama, fetcher);
      } catch (problem) {
        console.warn(`Ollama analysis failed, using the pixel heuristic: ${problem instanceof Error ? problem.message : problem}`);
        return analysisResult.parse({ ...fallback, explanation: `${fallback.explanation} (Local AI unavailable; pixel heuristic used.)`.slice(0, 1000) });
      }
    },
  };
}
