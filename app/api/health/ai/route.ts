import { liveProvider } from "@/lib/analysis";
import { reply, serve } from "@/lib/validation/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return serve(async () => reply(await liveProvider().health()));
}
