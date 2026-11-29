import { commands } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return serve(() => commands.location(request), { access: { request, kind: "operator" } });
}
