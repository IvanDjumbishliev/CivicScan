import type { TactileSighting } from "./tactile";

export type LatLon = [number, number];
export type TactileLines = {
  /** Runs of consecutive sightings in one scan session, each step at most maxGapM apart: drawn as yellow lines. */
  lines: LatLon[][];
  /** Sightings with no neighbour close enough for a line: drawn as a short yellow mark. */
  spots: LatLon[];
};

/** Photos are triggered by distance changes, so a gap above this is treated as "paving not seen in between". */
export const maxGapM = 60;

function metres(a: LatLon, b: LatLon) {
  const rad = Math.PI / 180;
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** One run of tactile paving: consecutive sightings of one walk, with the photos it was built from. */
export type TactileRunInput = { captureIds: string[]; points: LatLon[] };

/** Groups sightings by scan session in time order and splits wherever two consecutive fixes are more than maxGapM apart. */
export function tactileRuns(sightings: readonly TactileSighting[]): TactileRunInput[] {
  const sessions = new Map<string, TactileSighting[]>();
  for (const sighting of sightings) if (sighting.latitude !== null && sighting.longitude !== null) sessions.set(sighting.sessionId, [...(sessions.get(sighting.sessionId) ?? []), sighting]);
  const runs: TactileRunInput[] = [];
  for (const group of sessions.values()) {
    let run: TactileRunInput = { captureIds: [], points: [] };
    for (const item of [...group].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))) {
      const point: LatLon = [item.latitude!, item.longitude!];
      if (run.points.length && metres(run.points[run.points.length - 1], point) > maxGapM) { runs.push(run); run = { captureIds: [], points: [] }; }
      run.captureIds.push(item.captureId);
      run.points.push(point);
    }
    if (run.points.length) runs.push(run);
  }
  return runs;
}

/** Yellow map overlay for tactile paving seen by the AI. Straight lines between GPS fixes, not surveyed paving. */
export function tactileLines(sightings: readonly TactileSighting[]): TactileLines {
  const runs = tactileRuns(sightings);
  return { lines: runs.filter((run) => run.points.length >= 2).map((run) => run.points), spots: runs.filter((run) => run.points.length === 1).map((run) => run.points[0]) };
}
