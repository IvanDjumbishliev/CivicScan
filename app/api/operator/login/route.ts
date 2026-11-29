import { repository } from "@/lib/database";
import { createOperatorToken, operatorConfig, secretEquals, sessionCookie } from "@/lib/operator/auth";
import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { HttpError, readBody, serve } from "@/lib/validation/http";

export const runtime = "nodejs";

const windowMs = 10 * 60_000;
const maxFailures = 10;

export function POST(request: Request) {
  return serve(async () => {
    const config = operatorConfig();
    if (!publicDemoEnabled() || !config) throw new HttpError(403, "operator_unavailable", "Operator sign-in is unavailable.");
    if (request.headers.get("origin") !== config.origin) throw new HttpError(403, "origin_not_allowed", "Use the configured CivicScan HTTPS origin.");
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
      throw new HttpError(415, "media_type", "Use the operator sign-in form.");
    }
    const input = new URLSearchParams((await readBody(request, 4096)).toString("utf8"));
    const db = repository();
    const now = Date.now();
    const login = db.transaction(() => {
      const prior = db.get("operatorLimit", "login");
      const limit = prior && prior.until > now ? prior : { failures: 0, until: now + windowMs };
      if (limit.failures >= maxFailures) return { retryAfter: Math.ceil((limit.until - now) / 1000) };
      if (secretEquals(input.get("secret") ?? "", config.secret)) return { token: createOperatorToken(config, now) };
      db.save("operatorLimit", "login", "auth", { ...limit, failures: limit.failures + 1 });
      return {};
    });
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (login.retryAfter !== undefined) {
      headers.set("Retry-After", String(login.retryAfter));
      return new Response("Too many attempts. Return to the sign-in page and try again after the waiting period.", { status: 429, headers });
    }
    headers.set("Location", login.token ? "/scan" : "/operator?error=invalid");
    if (login.token) headers.set("Set-Cookie", sessionCookie(login.token));
    return new Response(null, { status: 303, headers });
  }, { publicRead: true });
}
