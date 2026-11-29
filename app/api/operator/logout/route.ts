import { sessionCookie } from "@/lib/operator/auth";
import { requireOperator, serve } from "@/lib/validation/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return serve(() => {
    requireOperator(request);
    return new Response(null, { status: 303, headers: {
      Location: "/", "Set-Cookie": sessionCookie("", 0), "Cache-Control": "no-store",
    } });
  }, { access: { request, kind: "operator" } });
}
