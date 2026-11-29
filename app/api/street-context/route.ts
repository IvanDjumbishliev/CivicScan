import { parseNear } from "@/lib/impact/projects";
import { streetContext } from "@/lib/impact/osm-context/service";

import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { publicDemoPoints } from "@/lib/public-demo/procurement";
import { covers, osmSnapshot, summarizeContext } from "@/lib/impact/street-context";
import bundled from "@/lib/impact/osm-context/burgas-snapshot.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/street-context?near=<reportId>:<lat>,<lon>[&near=…]
 *
 * OpenStreetMap crossings, transit stops and kerbs within 100 m of each report. Always answers
 * immediately from memory, disk cache or the bundled snapshot (202 while a first fetch runs).
 * Owned by Frontend (lib/impact/osm-context); this handler only wires the request.
 */
export async function GET(request: Request) {
  if (publicDemoEnabled()) {
    const snapshot = osmSnapshot.parse(bundled);
    const points = publicDemoPoints(request).filter((point) => covers(snapshot.bbox, [point]));
    const body = points.length ? summarizeContext(points, snapshot, "snapshot", false)
      : { status: "pending", message: "No bundled street context for these demo reports." };
    return Response.json(body, { status: points.length ? 200 : 202, headers: { "Cache-Control": "no-store" } });
  }
  const body = await streetContext().lookup(parseNear(new URL(request.url).searchParams.getAll("near")));
  return Response.json(body, { status: body.status === "ready" ? 200 : 202, headers: { "Cache-Control": "no-store" } });
}
