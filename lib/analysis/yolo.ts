import { z } from "zod";
import { analysisResult, type AnalysisResult } from "@/lib/contracts";

/**
 * Local YOLO detectors (scripts/yolo_service.py), off unless CIVICSCAN_YOLO_URL is set.
 * - pothole: dronefreak/rdd2022-yolov8m, pothole class only. Trained on dashcam road views, so it misses
 *   many close-up holes; a miss is not evidence that the surface is fine.
 * - tactile: GuideTWSI yolo11n_tactile. Recognises tactile paving only. It cannot tell intact from
 *   broken paving, so a tactile detection is never a defect and never creates a report.
 * Scores are uncalibrated. Every resulting report stays pending for human review.
 */

export type YoloConfig = { url: string; timeoutMs: number };

export function yoloConfig(env: Record<string, string | undefined> = process.env): YoloConfig | null {
  const url = env.CIVICSCAN_YOLO_URL?.trim();
  if (!url) return null;
  const timeout = Number(env.CIVICSCAN_YOLO_TIMEOUT_MS);
  return { url: url.replace(/\/+$/, ""), timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 15000 };
}

const unit = z.number().min(0).max(1);
const detection = z.object({
  model: z.enum(["pothole", "tactile"]),
  class: z.string().min(1).max(64),
  confidence: unit,
  boxNormalized: z.tuple([unit, unit, unit, unit]),
  /** Segmentation outline from the tactile model, normalized to the image. */
  polygonNormalized: z.array(z.tuple([unit, unit])).min(3).max(200).optional(),
});
export const yoloResponse = z.object({
  elapsedMs: z.number().nonnegative(),
  imageWidthPx: z.number().int().positive(),
  imageHeightPx: z.number().int().positive(),
  detections: z.array(detection).max(300),
});
export type YoloResponse = z.infer<typeof yoloResponse>;
export type YoloDetection = z.infer<typeof detection>;

/** Matches the app rule that only detected=true with confidence >= 0.5 creates a report. */
export const potholeThreshold = 0.5;
/** Chosen in the standalone test: a hand scored 0.70, real tactile paving 0.78 to 0.97. */
export const tactileThreshold = 0.75;
/** YOLO scores are not probabilities; cap them like the Ollama confidence. */
const maxConfidence = 0.85;
export const yoloLabel = "Local YOLO (RDD2022 pothole + GuideTWSI tactile)";

export async function detectWithYolo(jpeg: Uint8Array, config: YoloConfig, fetcher: typeof fetch = fetch): Promise<YoloResponse> {
  const response = await fetcher(`${config.url}/detect`, {
    method: "POST",
    signal: AbortSignal.timeout(config.timeoutMs),
    headers: { "Content-Type": "image/jpeg" },
    body: Buffer.from(jpeg),
  });
  if (!response.ok) throw new Error(`YOLO HTTP ${response.status}`);
  return yoloResponse.parse(await response.json());
}

type Box = YoloDetection["boxNormalized"];
const area = ([x1, y1, x2, y2]: Box) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
function coveredShare(inner: Box, outer: Box) {
  const overlap = area([Math.max(inner[0], outer[0]), Math.max(inner[1], outer[1]), Math.min(inner[2], outer[2]), Math.min(inner[3], outer[3])]);
  const own = area(inner);
  return own > 0 ? overlap / own : 0;
}

export type YoloSummary = { pothole: YoloDetection | null; tactile: YoloDetection | null; tactiles: YoloDetection[]; ignoredOnTactile: number };

/**
 * Best pothole and tactile detections above their thresholds. Tactile studs look like rough surface to the
 * pothole model, so a pothole box lying mostly (>= 50 %) on recognised tactile paving is ignored.
 */
export function summarizeYolo(response: YoloResponse): YoloSummary {
  const best = (items: YoloDetection[]) => items.reduce<YoloDetection | null>((top, item) => (!top || item.confidence > top.confidence ? item : top), null);
  const tactiles = response.detections.filter((d) => d.model === "tactile" && d.confidence >= tactileThreshold);
  const potholes = response.detections.filter((d) => d.model === "pothole" && d.class === "pothole" && d.confidence >= potholeThreshold);
  const kept = potholes.filter((p) => !tactiles.some((t) => coveredShare(p.boxNormalized, t.boxNormalized) >= 0.5));
  return { pothole: best(kept), tactile: best(tactiles), tactiles, ignoredOnTactile: potholes.length - kept.length };
}

const disruptionNote = "Tactile paving damage check: unavailable (not implemented).";
const clip = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 1000);

/**
 * Combines YOLO with the Ollama or heuristic result (`base`). `yolo` is null when the YOLO check failed.
 * - YOLO pothole above threshold: detected pothole; the base explanation is kept when Ollama answered.
 * - Tactile paving recognised and no YOLO pothole: nothing from the base is turned into a report. Ollama
 *   flagged intact tactile studs as an obstacle in testing, and intact tactile paving must never create a report.
 * - YOLO failed: base result, with the explanation saying the YOLO check was unavailable.
 */
export function combineWithYolo(base: AnalysisResult, yolo: YoloSummary | null, baseFromOllama: boolean): AnalysisResult {
  if (!yolo) {
    return analysisResult.parse({ ...base, explanation: clip(`${base.explanation} YOLO check unavailable, so this is not a confirmed absence of defects.`) });
  }
  const parts: string[] = [];
  if (yolo.pothole) parts.push(`${yoloLabel}: pothole ${yolo.pothole.confidence.toFixed(2)}.`);
  else parts.push(`${yoloLabel}: no pothole above ${potholeThreshold}${yolo.ignoredOnTactile ? ` (${yolo.ignoredOnTactile} box on tactile paving ignored)` : ""}; it misses many close-up holes.`);
  parts.push(yolo.tactile ? `Tactile paving recognised (${yolo.tactile.confidence.toFixed(2)}, test output, not a defect).` : "No tactile paving recognised.");
  parts.push(disruptionNote);
  const summary = parts.join(" ");

  if (yolo.pothole) {
    const confidence = Number(Math.min(maxConfidence, yolo.pothole.confidence).toFixed(2));
    const severity = baseFromOllama && base.detected
      ? base.severity
      : { level: "moderate" as const, confidence: 0.3, explanation: "Severity not assessed by the detector; set on review." };
    const opinion = !baseFromOllama ? " Verify on site." : base.detected ? ` ${base.explanation}` : ` The local AI disagreed and saw no defect: ${base.explanation}`;
    return analysisResult.parse({ detected: true, category: "pothole", confidence, severity, explanation: clip(`${summary}${opinion}`) });
  }
  if (yolo.tactile && base.detected) {
    return analysisResult.parse({
      ...base,
      detected: false,
      category: "other",
      explanation: clip(`${summary} The finding below was not turned into a report: tactile studs look like damage or obstacles to the other models, and intact tactile paving must not be reported. Report real damage or obstacles manually. ${base.explanation}`),
    });
  }
  return analysisResult.parse({ ...base, explanation: clip(`${summary} ${base.explanation}`) });
}
