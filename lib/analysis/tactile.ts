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
export const tactileResponse = z.object({ sightings: z.array(tactileSighting) });
export type TactileSighting = z.infer<typeof tactileSighting>;
