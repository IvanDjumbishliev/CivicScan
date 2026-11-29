import { commands } from "@/lib/validation/commands";
import { serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return serve(() => commands.telemetry(request), { access: { request, kind: "device" } });
}
