import type { AnalysisResult } from "@/lib/contracts";

/**
 * Local pixel heuristic for surface defects. Runs identically in the browser (canvas pixels) and on the
 * server (decoded JPEG), needs no network or paid service, and is deterministic for a given image.
 *
 * It looks for a compact region in the lower part of the frame (where the pavement usually is) that is
 * much darker than the surrounding surface, plus the density of strong edges (cracks, broken slabs).
 * It is a prototype screening aid, not a classifier: shadows, puddles and dark paint trigger it too.
 */

export type Pixels = { data: ArrayLike<number>; width: number; height: number; channels: 3 | 4 };

export type HeuristicMeasures = {
  /** Largest connected dark region as a share of the inspected lower frame (0–1). */
  darkRegionRatio: number;
  /** Share of inspected cells containing strong luminance edges (0–1). */
  edgeRatio: number;
  /** Median luminance of the inspected region (0–255). */
  medianLuminance: number;
};

export const heuristicLabel = "Prototype pixel heuristic";
const caveat = "Local automated check, no AI service. Shadows, puddles and dark paint can trigger it; verify on site.";

const gridWidth = 48;
const gridHeight = 32;
/** Inspect the lower 60% of the frame. */
const roiTop = 0.4;

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function measurePixels({ data, width, height, channels }: Pixels): HeuristicMeasures {
  if (width < 8 || height < 8 || data.length < width * height * channels) {
    return { darkRegionRatio: 0, edgeRatio: 0, medianLuminance: 0 };
  }
  const top = Math.floor(height * roiTop);
  const roiHeight = height - top;
  const cells = new Float64Array(gridWidth * gridHeight);
  const counts = new Uint32Array(gridWidth * gridHeight);
  const edges = new Uint32Array(gridWidth * gridHeight);
  const step = Math.max(1, Math.floor(Math.min(width / (gridWidth * 4), roiHeight / (gridHeight * 4))));
  const luminance = (x: number, y: number) => {
    const i = (y * width + x) * channels;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  for (let y = top; y < height - step; y += step) {
    const gy = Math.min(gridHeight - 1, Math.floor(((y - top) / roiHeight) * gridHeight));
    for (let x = 0; x < width - step; x += step) {
      const gx = Math.min(gridWidth - 1, Math.floor((x / width) * gridWidth));
      const cell = gy * gridWidth + gx;
      const value = luminance(x, y);
      cells[cell] += value;
      counts[cell]++;
      if (Math.abs(value - luminance(x + step, y)) + Math.abs(value - luminance(x, y + step)) > 60) edges[cell]++;
    }
  }
  const means = Array.from(cells, (sum, cell) => counts[cell] ? sum / counts[cell] : 0);
  const sorted = [...means].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const threshold = Math.min(median * 0.6, median - 35);
  const dark = means.map((value, cell) => counts[cell] > 0 && value < threshold);

  let largest = 0;
  const seen = new Uint8Array(dark.length);
  for (let start = 0; start < dark.length; start++) {
    if (!dark[start] || seen[start]) continue;
    let size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const cell = stack.pop()!;
      size++;
      const x = cell % gridWidth;
      const neighbours = [x > 0 ? cell - 1 : -1, x < gridWidth - 1 ? cell + 1 : -1, cell - gridWidth, cell + gridWidth];
      for (const next of neighbours) {
        if (next >= 0 && next < dark.length && dark[next] && !seen[next]) { seen[next] = 1; stack.push(next); }
      }
    }
    largest = Math.max(largest, size);
  }
  const edgeCells = Array.from(edges, (count, cell) => counts[cell] > 0 && count / counts[cell] > 0.25).filter(Boolean).length;
  return { darkRegionRatio: largest / dark.length, edgeRatio: edgeCells / dark.length, medianLuminance: Math.round(median) };
}

/** Turns measurements into a pending-review analysis. Never claims "critical"; confidence stays modest. */
export function classifyMeasures(measures: HeuristicMeasures): AnalysisResult {
  const { darkRegionRatio: dark, edgeRatio: edge } = measures;
  const evidence = `Dark region ${percent(dark)} of lower frame, edge density ${percent(edge)}.`;
  // A region filling most of the frame is lighting or a dark surface, not a hole.
  const hole = dark >= 0.03 && dark <= 0.6;
  const rough = edge >= 0.18;
  if (!hole && !rough) {
    return {
      detected: false, category: "other", confidence: 0.3,
      severity: { level: "low", confidence: 0.3, explanation: `${heuristicLabel}: no clear surface defect found. ${evidence}` },
      explanation: `${heuristicLabel}: no clear defect found. ${evidence} ${caveat}`,
    };
  }
  if (hole) {
    const level = dark >= 0.15 ? "high" : dark >= 0.07 ? "moderate" : "low";
    const confidence = Math.min(0.68, 0.5 + dark + (rough ? 0.05 : 0));
    return {
      detected: true, category: "pothole", confidence: Number(confidence.toFixed(2)),
      severity: { level, confidence: 0.4, explanation: `${heuristicLabel}: severity estimated from the dark region's size only. ${evidence}` },
      explanation: `${heuristicLabel}: possible hole or depression. ${evidence} ${caveat}`,
    };
  }
  const confidence = Math.min(0.62, 0.45 + edge / 2);
  return {
    detected: true, category: "damaged-sidewalk", confidence: Number(confidence.toFixed(2)),
    severity: { level: edge >= 0.35 ? "moderate" : "low", confidence: 0.35, explanation: `${heuristicLabel}: severity estimated from edge density only. ${evidence}` },
    explanation: `${heuristicLabel}: possible cracked or broken surface. ${evidence} ${caveat}`,
  };
}

export const analyzePixels = (pixels: Pixels) => classifyMeasures(measurePixels(pixels));
