import { z } from "zod";
import type { ReportPoint } from "@/lib/impact/projects";

/**
 * Pedestrian street context from OpenStreetMap: crossings, transit stops and kerb nodes near each
 * barrier report. Context only: it never changes severity, priority or barrier metrics.
 * OSM tagging is incomplete, so a missing crossing or tag is "not mapped", not "not there".
 * Shared by /api/street-context and the browser, so this module has no Node-only imports.
 */

export const contextRadiusM = 100;

export const osmFeature = z.object({
  id: z.number().int(),
  kind: z.enum(["crossing", "stop", "kerb"]),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** Crossings only: controlled by traffic signals. */
  signals: z.boolean().nullable(),
  tactile: z.boolean().nullable(),
  /** OSM `kerb` value, such as lowered, flush or raised. */
  kerb: z.string().max(40).nullable(),
  wheelchair: z.enum(["yes", "limited", "no", "designated"]).nullable(),
  name: z.string().max(200).nullable(),
});
export type OsmFeature = z.infer<typeof osmFeature>;

export const bbox = z.object({ south: z.number(), west: z.number(), north: z.number(), east: z.number() });
export type Bbox = z.infer<typeof bbox>;

export const osmSnapshot = z.object({ osmTimestamp: z.string(), bbox, features: z.array(osmFeature).max(50000) });
export type OsmSnapshot = z.infer<typeof osmSnapshot>;

export const reportContext = z.object({
  reportId: z.string(),
  crossings: z.number().int().nonnegative(),
  signalCrossings: z.number().int().nonnegative(),
  tactileCrossings: z.number().int().nonnegative(),
  /** Crossing or kerb nodes tagged kerb=lowered/flush/no (step-free). */
  stepFreeKerbs: z.number().int().nonnegative(),
  stops: z.number().int().nonnegative(),
  /** Stops tagged wheelchair=yes or designated. */
  wheelchairStops: z.number().int().nonnegative(),
  /** Metres to the nearest mapped crossing; null when none is mapped within the reach of the loaded data area. */
  nearestCrossingM: z.number().nonnegative().nullable(),
  nearestStopM: z.number().nonnegative().nullable(),
});
export type ReportContext = z.infer<typeof reportContext>;

export const contextOrigin = z.enum(["live", "cache", "snapshot"]);

export const streetContextResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending"), message: z.string() }),
  z.object({
    status: z.literal("ready"),
    source: z.object({
      name: z.string(), license: z.string(), origin: contextOrigin, osmTimestamp: z.string(), radiusM: z.number().positive(),
      /** Features in the loaded data area, by kind. */
      area: z.object({ crossings: z.number().int(), stops: z.number().int(), kerbs: z.number().int() }),
      /** Distinct features within radiusM of at least one report. */
      nearReports: z.object({ crossings: z.number().int(), stops: z.number().int(), tactile: z.number().int(), stepFree: z.number().int() }),
      refreshing: z.boolean(),
    }),
    reports: z.array(reportContext),
  }),
]);
export type StreetContextResponse = z.infer<typeof streetContextResponse>;
export type ReadyStreetContext = Extract<StreetContextResponse, { status: "ready" }>;

/** Great-circle distance in metres. */
export function metres(a: { latitude: number; longitude: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.longitude) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

const stepFree = (feature: OsmFeature) => feature.kerb === "lowered" || feature.kerb === "flush" || feature.kerb === "no";

/** True when every point plus `marginM` lies inside the box. */
export function covers(box: Bbox, points: readonly ReportPoint[], marginM = contextRadiusM) {
  return points.every(({ latitude, longitude }) => {
    const dLat = marginM / 111320;
    const dLon = marginM / (111320 * Math.cos(latitude * Math.PI / 180));
    return latitude - dLat >= box.south && latitude + dLat <= box.north && longitude - dLon >= box.west && longitude + dLon <= box.east;
  });
}

/** Box around the points with `marginM` padding (used for live Overpass queries). */
export function boxAround(points: readonly ReportPoint[], marginM = 400): Bbox {
  const lat = points.map((p) => p.latitude);
  const lon = points.map((p) => p.longitude);
  const dLat = marginM / 111320;
  const dLon = marginM / (111320 * Math.cos((Math.max(...lat) + Math.min(...lat)) / 2 * Math.PI / 180));
  const round = (value: number, up: boolean) => (up ? Math.ceil : Math.floor)(value * 1000) / 1000;
  return { south: round(Math.min(...lat) - dLat, false), west: round(Math.min(...lon) - dLon, false), north: round(Math.max(...lat) + dLat, true), east: round(Math.max(...lon) + dLon, true) };
}

export function contextForReport(point: ReportPoint, features: readonly OsmFeature[], radiusM = contextRadiusM): ReportContext {
  let nearestCrossingM: number | null = null;
  let nearestStopM: number | null = null;
  const context = { reportId: point.id, crossings: 0, signalCrossings: 0, tactileCrossings: 0, stepFreeKerbs: 0, stops: 0, wheelchairStops: 0 };
  for (const feature of features) {
    const distance = metres(point, feature);
    if (feature.kind === "crossing") nearestCrossingM = Math.min(nearestCrossingM ?? Infinity, distance);
    if (feature.kind === "stop") nearestStopM = Math.min(nearestStopM ?? Infinity, distance);
    if (distance > radiusM) continue;
    if (stepFree(feature)) context.stepFreeKerbs++;
    if (feature.kind === "crossing") {
      context.crossings++;
      if (feature.signals) context.signalCrossings++;
      if (feature.tactile) context.tactileCrossings++;
    } else if (feature.kind === "stop") {
      context.stops++;
      if (feature.wheelchair === "yes" || feature.wheelchair === "designated") context.wheelchairStops++;
    }
  }
  const round = (value: number | null) => value === null ? null : Math.round(value);
  return { ...context, nearestCrossingM: round(nearestCrossingM), nearestStopM: round(nearestStopM) };
}

/** Builds the ready response from loaded features. */
export function summarizeContext(points: readonly ReportPoint[], data: OsmSnapshot, origin: z.infer<typeof contextOrigin>, refreshing: boolean, radiusM = contextRadiusM): ReadyStreetContext {
  const near = data.features.filter((feature) => points.some((point) => metres(point, feature) <= radiusM));
  const count = (list: readonly OsmFeature[], test: (feature: OsmFeature) => boolean) => list.filter(test).length;
  return {
    status: "ready",
    source: {
      name: "OpenStreetMap (Overpass API)", license: "© OpenStreetMap contributors, ODbL 1.0", origin, osmTimestamp: data.osmTimestamp, radiusM,
      area: { crossings: count(data.features, (f) => f.kind === "crossing"), stops: count(data.features, (f) => f.kind === "stop"), kerbs: count(data.features, (f) => f.kerb !== null) },
      nearReports: { crossings: count(near, (f) => f.kind === "crossing"), stops: count(near, (f) => f.kind === "stop"), tactile: count(near, (f) => f.tactile === true), stepFree: count(near, stepFree) },
      refreshing,
    },
    reports: points.map((point) => {
      const context = contextForReport(point, data.features, radiusM);
      // A nearest distance is only trustworthy when the data area reaches that far around the report.
      const trusted = (value: number | null) => value !== null && covers(data.bbox, [point], value) ? value : null;
      return { ...context, nearestCrossingM: trusted(context.nearestCrossingM), nearestStopM: trusted(context.nearestStopM) };
    }),
  };
}

/** Converts Overpass JSON elements into compact features, dropping anything unrecognised. */
export function parseOverpass(json: unknown): OsmFeature[] {
  const elements = (json as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) throw new Error("Overpass response has no elements");
  const features: OsmFeature[] = [];
  for (const element of elements) {
    const { id, lat, lon, tags = {} } = element as { id?: unknown; lat?: unknown; lon?: unknown; tags?: Record<string, string> };
    if (typeof id !== "number" || typeof lat !== "number" || typeof lon !== "number") continue;
    const kind = tags.highway === "crossing" ? "crossing" : tags.highway === "bus_stop" || tags.public_transport === "platform" ? "stop" : tags.kerb ? "kerb" : null;
    if (!kind) continue;
    const parsed = osmFeature.safeParse({
      id, kind, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)),
      signals: kind === "crossing" ? tags.crossing === "traffic_signals" || tags["crossing:signals"] === "yes" : null,
      tactile: tags.tactile_paving === "yes" ? true : tags.tactile_paving === "no" ? false : null,
      kerb: tags.kerb ?? null,
      wheelchair: ["yes", "limited", "no", "designated"].includes(tags.wheelchair) ? tags.wheelchair : null,
      name: kind === "stop" ? tags.name ?? null : null,
    });
    if (parsed.success) features.push(parsed.data);
  }
  return features;
}

export function overpassQuery({ south, west, north, east }: Bbox) {
  const box = `${south},${west},${north},${east}`;
  return `[out:json][timeout:80];(node["highway"~"^(bus_stop|crossing)$"](${box});node["public_transport"="platform"](${box});node["kerb"](${box}););out qt;`;
}
