import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const operatorCookie = "__Host-civicscan-operator";
const lifetime = 8 * 60 * 60;
const digest = (value: string) => createHash("sha256").update(value).digest();
export const secretEquals = (actual: string, expected: string) => timingSafeEqual(digest(actual), digest(expected));

export function operatorConfig() {
  const secret = process.env.CIVICSCAN_OPERATOR_SECRET;
  const key = process.env.CIVICSCAN_OPERATOR_SESSION_KEY;
  const origin = process.env.CIVICSCAN_PUBLIC_ORIGIN;
  const device = process.env.CIVICSCAN_DEVICE_TOKEN;
  if (!secret || secret.length < 32 || !key || key.length < 32 || secret === key ||
      secret === device || key === device || !origin) return null;
  const url = URL.parse(origin);
  if (!url || url.protocol !== "https:" || url.origin !== origin) return null;
  return { secret, key, origin };
}

const signature = (payload: string, { key, secret }: NonNullable<ReturnType<typeof operatorConfig>>) =>
  createHmac("sha256", key).update(secret).update(":").update(payload).digest("base64url");

export function sessionCookie(token: string, maxAge = lifetime) {
  return `${operatorCookie}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

export function createOperatorToken(config: NonNullable<ReturnType<typeof operatorConfig>>, now = Date.now()) {
  const payload = `${Math.floor(now / 1000) + lifetime}.${randomBytes(18).toString("base64url")}`;
  return `${payload}.${signature(payload, config)}`;
}

export function validOperatorToken(token: string | undefined, now = Date.now()) {
  const config = operatorConfig();
  if (!config || !token || !/^\d{10,12}\.[\w-]{24}\.[\w-]{43}$/.test(token)) return false;
  const [expires, nonce, mac] = token.split(".");
  return Number(expires) > Math.floor(now / 1000) && secretEquals(mac, signature(`${expires}.${nonce}`, config));
}

export function operatorRequest(request: Request) {
  const token = request.headers.get("cookie")?.split(";").map((pair) => pair.trim())
    .find((pair) => pair.startsWith(`${operatorCookie}=`))?.slice(operatorCookie.length + 1);
  return validOperatorToken(token);
}
