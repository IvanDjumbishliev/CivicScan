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

/** Yellow map overlay for tactile paving seen by the AI. Straight lines between GPS fixes, not surveyed paving. */
export function tactileLines(sightings: readonly TactileSighting[]): TactileLines {
  const sessions = new Map<string, TactileSighting[]>();
  for (const sighting of sightings) if (sighting.latitude !== null && sighting.longitude !== null) sessions.set(sighting.sessionId, [...(sessions.get(sighting.sessionId) ?? []), sighting]);
  const lines: LatLon[][] = [];
  const spots: LatLon[] = [];
  for (const group of sessions.values()) {
    const points = [...group].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)).map((item): LatLon => [item.latitude!, item.longitude!]);
    let run: LatLon[] = [];
    const flush = () => { if (run.length >= 2) lines.push(run); else if (run.length === 1) spots.push(run[0]); run = []; };
    for (const point of points) {
      if (run.length && metres(run[run.length - 1], point) > maxGapM) flush();
      run.push(point);
    }
    flush();
  }
  return { lines, spots };
}
