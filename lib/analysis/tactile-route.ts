import { z } from "zod";
import { tactileRuns, type LatLon } from "./tactile-lines";
import type { TactilePath, TactileRun, TactileSighting } from "./tactile";

/**
 * Snaps each run of tactile sightings to walkable paths with an OSRM foot router (default: the public
 * OpenStreetMap Germany instance), so the yellow line follows pavements instead of crossing buildings.
 * Only the sighting coordinates are sent. Any failure, or a route much longer than the straight line,
 * falls back to the straight line, labelled snapped=false. Results are cached in memory per run.
 */
const routerUrl = () => (process.env.CIVICSCAN_FOOT_ROUTER_URL?.trim() || "https://routing.openstreetmap.de/routed-foot").replace(/\/+$/, "");
const routeResponse = z.object({
  code: z.literal("Ok"),
  routes: z.array(z.object({ distance: z.number().nonnegative(), geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])).min(2) }) })).min(1),
});
const cache = new Map<string, TactilePath>();
const maxDetour = 2.5;

function metres(a: LatLon, b: LatLon) {
  const rad = Math.PI / 180;
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export async function snapRun(run: LatLon[], fetcher: typeof fetch = fetch, timeoutMs = 5000): Promise<TactilePath> {
  const key = run.map(([lat, lon]) => `${lat.toFixed(6)},${lon.toFixed(6)}`).join(";");
  const cached = cache.get(key);
  if (cached) return cached;
  const straight: TactilePath = { points: run, snapped: false };
  try {
    const coords = run.map(([lat, lon]) => `${lon},${lat}`).join(";");
    const response = await fetcher(`${routerUrl()}/route/v1/foot/${coords}?overview=full&geometries=geojson`, {
      signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "CivicScan prototype (tactile paving map)" },
    });
    if (!response.ok) throw new Error(`router HTTP ${response.status}`);
    const route = routeResponse.parse(await response.json()).routes[0];
    const direct = run.slice(1).reduce((sum, point, index) => sum + metres(run[index], point), 0);
    if (route.distance > maxDetour * direct + 50) throw new Error(`detour ${Math.round(route.distance)} m for ${Math.round(direct)} m`);
    const path: TactilePath = { points: route.geometry.coordinates.map(([lon, lat]): LatLon => [lat, lon]), snapped: true };
    cache.set(key, path);
    return path;
  } catch (problem) {
    console.warn(`[tactile] Could not snap a run of ${run.length} sightings to footpaths: ${problem instanceof Error ? problem.message : String(problem)}. Drawing a straight line.`);
    return straight;
  }
}

export async function tactileMap(sightings: TactileSighting[], fetcher: typeof fetch = fetch) {
  const runs: TactileRun[] = await Promise.all(tactileRuns(sightings).map(async ({ captureIds, points }) => {
    const path = points.length >= 2 ? await snapRun(points, fetcher) : { points, snapped: false };
    return { id: captureIds[0], captureIds, points: path.points, snapped: path.snapped };
  }));
  return { sightings, runs };
}
