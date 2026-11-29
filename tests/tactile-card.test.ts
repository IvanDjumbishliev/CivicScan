import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

Object.assign(globalThis, { React });
import { tactileRuns } from "@/lib/analysis/tactile-lines";
import type { TactileRun, TactileSighting } from "@/lib/analysis/tactile";
import { TactileCard, tactileRunLabel } from "@/components/map/tactile-card";

const session = "11111111-1111-4111-8111-111111111111";
const sighting = (n: number, second: number, confidence: number, accuracyM: number | null = 4): TactileSighting => ({
  captureId: `00000000-0000-4000-8000-00000000000${n}`, sessionId: session, mode: "live", capturedAt: `2026-11-29T09:11:${String(second).padStart(2, "0")}.000Z`,
  latitude: 42.46193, longitude: 27.41855 + n * 0.00001, accuracyM, confidence,
  regions: [{ confidence, box: [0.1, 0, 0.3, 1], polygon: [[0.1, 0], [0.3, 0], [0.3, 1], [0.1, 1]] }],
});

it("keeps the photo ids of each run in time order", () => {
  const runs = tactileRuns([sighting(2, 49, 0.96), sighting(1, 46, 0.95)]);
  expect(runs).toEqual([{ captureIds: [sighting(1, 46, 0.95).captureId, sighting(2, 49, 0.96).captureId], points: [[42.46193, 27.41856], [42.46193, 27.41857]] }]);
});

it("shows when, how sure and how precise, plus every photo with its red outline and time", () => {
  const items = [sighting(1, 46, 0.953), sighting(2, 49, 0.956), sighting(3, 54, 0.887, null)];
  const run: TactileRun = { id: items[0].captureId, captureIds: items.map((item) => item.captureId), points: [[42.46193, 27.41856], [42.46193, 27.41858]], snapped: true };
  expect(tactileRunLabel(run, items, "UTC")).toBe("3 photos · 09:11:46–09:11:54");
  const html = renderToStaticMarkup(createElement(TactileCard, { run, sightings: items, onClose: () => {}, timeZone: "UTC" }));
  for (const text of ["Tactile paving (AI)", "AI test output", "Drawn along the walkable path", "29 Nov 2026, 09:11:46–09:11:54", "89%–96%", "±4 m", "does not say whether the paving is intact"]) expect(html).toContain(text);
  expect(html.match(/<polygon /g)).toHaveLength(3);
  expect(html).toContain(`/api/captures/${items[2].captureId}`);
  expect(html).toContain("09:11:54 · 89%</figcaption>");
});
