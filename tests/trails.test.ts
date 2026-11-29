import { expect, it, vi } from "vitest";
import { tactileLines } from "@/components/map/trails";
import type { TactileSighting } from "@/lib/analysis/tactile";

const s1 = "11111111-1111-4111-8111-111111111111", s2 = "22222222-2222-4222-8222-222222222222";
let n = 0;
const sighting = (sessionId: string, minute: number, latitude: number): TactileSighting => ({
  captureId: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, sessionId, mode: "live",
  capturedAt: `2026-11-29T10:${String(minute).padStart(2, "0")}:00.000Z`, latitude, longitude: 27.47, accuracyM: 6, confidence: 0.9, regions: [],
});

it("joins close consecutive sightings of one walk into a yellow line, in time order", () => {
  // 0.0003 deg latitude is about 33 m.
  const result = tactileLines([sighting(s1, 2, 42.5006), sighting(s1, 1, 42.5003), sighting(s1, 3, 42.5009)]);
  expect(result.lines).toEqual([[[42.5003, 27.47], [42.5006, 27.47], [42.5009, 27.47]]]);
  expect(result.spots).toEqual([]);
});

it("leaves sightings without GPS off the map", () => {
  expect(tactileLines([{ ...sighting(s1, 1, 42.5), latitude: null, longitude: null, accuracyM: null }])).toEqual({ lines: [], spots: [] });
});

it("breaks the line at gaps over 60 m and never joins different walks", () => {
  const result = tactileLines([
    sighting(s1, 1, 42.5000), sighting(s1, 2, 42.5003), // 33 m: a line
    sighting(s1, 3, 42.5020), // ~190 m further: a lone spot
    sighting(s2, 4, 42.5021), // another session, even though it is close
  ]);
  expect(result.lines).toEqual([[[42.5, 27.47], [42.5003, 27.47]]]);
  expect(result.spots).toEqual([[42.502, 27.47], [42.5021, 27.47]]);
});

it("snaps a run to the foot router's path, and falls back to a straight line on failure or a long detour", async () => {
  const { snapRun } = await import("@/lib/analysis/tactile-route");
  const run: [number, number][] = [[42.49, 27.4697], [42.4903, 27.4697]];
  const route = (distance: number) => vi.fn(async () => new Response(JSON.stringify({ code: "Ok", routes: [{ distance, geometry: { coordinates: [[27.4697, 42.49], [27.4698, 42.4901], [27.4697, 42.4903]] } }] })));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(await snapRun(run, route(40))).toEqual({ points: [[42.49, 27.4697], [42.4901, 27.4698], [42.4903, 27.4697]], snapped: true });
  const other: [number, number][] = [[42.5, 27.47], [42.5003, 27.47]];
  expect(await snapRun(other, route(900))).toEqual({ points: other, snapped: false });
  const third: [number, number][] = [[42.51, 27.47], [42.5103, 27.47]];
  expect(await snapRun(third, vi.fn(async () => { throw new TypeError("fetch failed"); }))).toEqual({ points: third, snapped: false });
});
