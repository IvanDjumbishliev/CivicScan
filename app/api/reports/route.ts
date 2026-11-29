import { commands } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return serve(() => commands.reports(request), { publicRead: true });
}

export function POST(request: Request) {
  return serve(() => commands.createReport(request), { access: { request, kind: "operator" } });
}
