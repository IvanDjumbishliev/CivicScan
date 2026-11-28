import { parseNear } from "@/lib/impact/projects";
import { streetContext } from "@/lib/impact/osm-context/service";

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
  const body = await streetContext().lookup(parseNear(new URL(request.url).searchParams.getAll("near")));
  return Response.json(body, { status: body.status === "ready" ? 200 : 202, headers: { "Cache-Control": "no-store" } });
}
