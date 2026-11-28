import { parseNear, type ProjectsResponse } from "@/lib/impact/projects";
import { ensureIndex, geocoder, matchProjects } from "@/lib/impact/public-projects/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/projects?near=<reportId>:<lat>,<lon>[&near=…]
 *
 * Public procurement records from ЦАИС ЕОП open data that name the street at each report's
 * location. The first call starts a background index of the last CIVICSCAN_EOP_DAYS days and
 * returns 202 with progress until it is ready. Owned by Frontend (lib/impact/public-projects);
 * this handler only wires the request.
 */
export async function GET(request: Request) {
  const points = parseNear(new URL(request.url).searchParams.getAll("near"));
  const state = ensureIndex();
  if (state.status !== "ready") {
    const body: ProjectsResponse = { status: "indexing", done: state.done, total: state.total };
    return Response.json(body, { status: 202, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const body: ProjectsResponse = await matchProjects(points, state, { geocode: geocoder() });
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: { code: "projects_unavailable", message: "Public project data could not be matched right now. Try again." } }, { status: 502 });
  }
}
