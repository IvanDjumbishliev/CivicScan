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
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
});
const latLon = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
/** A drawn run of tactile paving. snapped=true: follows walkable OpenStreetMap paths; false: straight between fixes. */
export const tactilePath = z.object({ points: z.array(latLon).min(2).max(5000), snapped: z.boolean() });
export const tactileResponse = z.object({ sightings: z.array(tactileSighting), paths: z.array(tactilePath).default([]), spots: z.array(latLon).default([]) });
export type TactilePath = z.infer<typeof tactilePath>;
export type TactileSighting = z.infer<typeof tactileSighting>;
