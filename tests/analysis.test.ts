import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { analysisResult } from "@/lib/contracts";
import { liveProvider } from "@/lib/analysis";
import { analyzePixels, heuristicLabel, measurePixels } from "@/lib/analysis/heuristic";

const width = 320;
const height = 240;

/** Uniform grey pavement with an optional dark ellipse in the lower half. */
function frame(hole: { rx: number; ry: number } | null, channels: 3 | 4 = 4) {
  const data = new Uint8ClampedArray(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = hole && ((x - 160) / hole.rx) ** 2 + ((y - 180) / hole.ry) ** 2 <= 1;
      const value = inside ? 25 : 150 + ((x * 7 + y * 13) % 9);
      const i = (y * width + x) * channels;
      data[i] = data[i + 1] = data[i + 2] = value;
      if (channels === 4) data[i + 3] = 255;
    }
  }
  return { data, width, height, channels };
}

afterEach(() => { delete process.env.CIVICSCAN_ANALYSIS_ENABLED; });

it("flags a compact dark region as a possible pothole with modest, labelled confidence", () => {
  const result = analysisResult.parse(analyzePixels(frame({ rx: 40, ry: 25 })));
  expect(result).toMatchObject({ detected: true, category: "pothole" });
  expect(result.confidence).toBeGreaterThanOrEqual(0.5);
  expect(result.confidence).toBeLessThanOrEqual(0.68);
  expect(result.severity.level).not.toBe("critical");
  expect(result.explanation).toContain(heuristicLabel);
  expect(result.explanation).toMatch(/no AI service/);
  expect(result.explanation).toMatch(/verify on site/);
});

it("stays clear on uniform pavement and ignores a frame that is dark overall", () => {
  expect(analyzePixels(frame(null)).detected).toBe(false);
  const dark = frame(null);
  dark.data.fill(20);
  expect(analyzePixels(dark).detected).toBe(false);
  expect(measurePixels({ data: [], width: 0, height: 0, channels: 4 }).darkRegionRatio).toBe(0);
});

it("is deterministic and gives the same answer for RGB and RGBA pixels", () => {
  const hole = { rx: 30, ry: 20 };
  expect(analyzePixels(frame(hole, 3))).toEqual(analyzePixels(frame(hole, 4)));
  expect(analyzePixels(frame(hole))).toEqual(analyzePixels(frame(hole)));
});

it("analyzes a real JPEG locally without any API key", async () => {
  delete process.env.OPENAI_API_KEY;
  const { data } = frame({ rx: 40, ry: 25 }, 3);
  const jpeg = await sharp(Buffer.from(data), { raw: { width, height, channels: 3 } }).jpeg({ quality: 80 }).toBuffer();
  const result = await liveProvider().analyze(new Uint8Array(jpeg));
  expect(result).toMatchObject({ detected: true, category: "pothole" });
  await expect(liveProvider().analyze(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ status: 422 });
});

it("can be switched off explicitly", () => {
  process.env.CIVICSCAN_ANALYSIS_ENABLED = "false";
  expect(() => liveProvider()).toThrow(/disabled/);
});
