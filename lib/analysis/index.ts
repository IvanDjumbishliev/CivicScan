import { analysisResult, type AnalysisResult } from "@/lib/contracts";
import { HttpError } from "@/lib/validation/http";
import { analyzePixels } from "./heuristic";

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
 * Live analysis runs a local pixel heuristic on this server. No image leaves the machine and no paid
 * or external AI service is called. Set CIVICSCAN_ANALYSIS_ENABLED=false to turn it off.
 */
export function liveProvider(): ImageProvider {
  if (process.env.CIVICSCAN_ANALYSIS_ENABLED === "false") {
    throw new HttpError(503, "analysis_unconfigured", "Image analysis is disabled on this server. You can submit a manual report.");
  }
  return {
    async analyze(jpeg) {
      try {
        const { default: sharp } = await import("sharp");
        const { data, info } = await sharp(jpeg).rotate().resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
          .removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return analysisResult.parse(analyzePixels({ data, width: info.width, height: info.height, channels: 3 }));
      } catch {
        throw new HttpError(422, "analysis_failed", "The image could not be decoded for local analysis. Retry or submit a manual report.");
      }
    },
  };
}
