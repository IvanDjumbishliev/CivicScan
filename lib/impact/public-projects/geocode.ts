import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheDir, eopUserAgent } from "./eop";

/**
 * OpenStreetMap Nominatim lookups: report coordinates → street name, and procurement address →
 * coordinates. Follows the public usage policy: an identifying User-Agent, at most one request per
 * second, and caching (memory plus a JSON file in the cache directory).
 */

export const nominatimBase = () => (process.env.CIVICSCAN_NOMINATIM_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");

export type Point = { latitude: number; longitude: number };
export type Geocoder = {
  streetAt(point: Point): Promise<string | null>;
  locate(query: { street: string; number: string | null; city: string }): Promise<(Point & { precision: "address" | "street" }) | null>;
};

type Cache = Record<string, unknown>;

export function nominatimGeocoder({ fetcher = fetch, spacingMs = 1100, dir = cacheDir() }: { fetcher?: typeof fetch; spacingMs?: number; dir?: string } = {}): Geocoder {
  const file = join(dir, "nominatim.json");
  let cache: Cache | null = null;
  let queue = Promise.resolve();
  let last = 0;

  async function load() {
    cache ??= await readFile(file, "utf8").then((text) => JSON.parse(text) as Cache).catch(() => ({}));
    return cache;
  }
  async function remember(key: string, value: unknown) {
    const data = await load();
    data[key] = value;
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(data)).catch(() => {});
  }
  /** Serializes requests with the required spacing. */
  function request(path: string): Promise<unknown> {
    const run = queue.then(async () => {
      const wait = last + spacingMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      last = Date.now();
      const response = await fetcher(`${nominatimBase()}${path}`, { headers: { "User-Agent": eopUserAgent, "Accept-Language": "bg" }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Nominatim returned HTTP ${response.status}`);
      return response.json() as Promise<unknown>;
    });
    queue = run.then(() => undefined, () => undefined);
    return run;
  }
  async function cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
    const data = await load();
    if (key in data) return data[key] as T;
    const value = await compute();
    await remember(key, value);
    return value;
  }

  return {
    streetAt({ latitude, longitude }) {
      const lat = latitude.toFixed(5);
      const lon = longitude.toFixed(5);
      return cached(`reverse:${lat},${lon}`, async () => {
        const data = await request(`/reverse?format=jsonv2&zoom=17&addressdetails=1&lat=${lat}&lon=${lon}`) as { address?: Record<string, string> };
        const address = data.address ?? {};
        return address.road ?? address.pedestrian ?? address.footway ?? address.square ?? null;
      });
    },
    locate({ street, number, city }) {
      const key = `search:${city}|${street}|${number ?? ""}`;
      return cached(key, async () => {
        const attempt = async (value: string, precision: "address" | "street") => {
          const params = new URLSearchParams({ format: "jsonv2", limit: "1", street: value, city, country: "Bulgaria" });
          const [hit] = await request(`/search?${params}`) as { lat?: string; lon?: string }[];
          const latitude = Number(hit?.lat);
          const longitude = Number(hit?.lon);
          return Number.isFinite(latitude) && Number.isFinite(longitude) && hit ? { latitude, longitude, precision } : null;
        };
        return (number ? await attempt(`${number} ${street}`, "address") : null) ?? await attempt(street, "street");
      });
    },
  };
}
