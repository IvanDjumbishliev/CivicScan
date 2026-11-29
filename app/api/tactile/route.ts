import { commands } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/tactile?mode=live|demo: where the local YOLO model saw tactile paving (test output, not reports). */
export function GET(request: Request) {
  return serve(() => commands.tactile(request));
}
