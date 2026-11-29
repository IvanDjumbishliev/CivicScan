import { z } from "zod";
import { id, mode, timestamp } from "@/lib/contracts";

/**
 * Where the local YOLO model recognised tactile paving on a located photo. Prototype test output: it says
 * paving was seen, not that it is intact or broken, and it never creates a report. Kept outside
 * lib/contracts on purpose (a proposed addition, not yet agreed with the team).
 */
export const tactileSighting = z.object({
  captureId: id,
  sessionId: id,
  mode,
  capturedAt: timestamp,
  /** null when the photo had no GPS match: it is outlined on the scan page but not drawn on the map. */
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  accuracyM: z.number().nonnegative().nullable(),
  confidence: z.number().min(0).max(1),
  /** Where in the photo the paving was found (normalized 0..1), for the red outline on the scan page. */
  regions: z.array(z.object({
    confidence: z.number().min(0).max(1),
    box: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]),
    polygon: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).max(200).nullable(),
  })).max(20).default([]),
});
export type TactileRegion = TactileSighting["regions"][number];
export const tactileCaptureResponse = z.object({ sighting: tactileSighting.nullable() });
const latLon = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
/** A drawn path. snapped=true: follows walkable OpenStreetMap paths; false: straight between fixes. */
export type TactilePath = { points: [number, number][]; snapped: boolean };
/**
 * One yellow mark on the map: the drawn points (one point for a lone sighting) and the photos it came from.
 * id is the first photo's capture id.
 */
export const tactileRun = z.object({ id, captureIds: z.array(id).min(1).max(1000), points: z.array(latLon).min(1).max(5000), snapped: z.boolean() });
export const tactileResponse = z.object({ sightings: z.array(tactileSighting), runs: z.array(tactileRun).default([]) });
export type TactileRun = z.infer<typeof tactileRun>;
export type TactileSighting = z.infer<typeof tactileSighting>;
