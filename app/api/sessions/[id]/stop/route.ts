import { commands, routeId } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => commands.stopSession(request, routeId.parse(await context.params).id), { access: { request, kind: "operator" } });
}
