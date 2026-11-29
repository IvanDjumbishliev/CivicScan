import { commands, routeId } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => commands.report(request, routeId.parse(await context.params).id), { publicRead: true });
}

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return serve(async () => commands.patchReport(request, routeId.parse(await context.params).id), { access: { request, kind: "operator" } });
}
