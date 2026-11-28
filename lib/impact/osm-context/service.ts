import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { boxAround, covers, osmSnapshot, overpassQuery, parseOverpass, summarizeContext, type OsmSnapshot, type StreetContextResponse } from "@/lib/impact/street-context";
import type { ReportPoint } from "@/lib/impact/projects";
import { cacheDir, eopUserAgent } from "@/lib/impact/public-projects/eop";
import bundled from "./burgas-snapshot.json";

/**
 * Street context never waits on the network. A request is answered from memory, the disk cache or
 * the bundled Burgas snapshot (captured 2026-11-28 for the demo area). When none covers the reports,
 * or the data is older than a week, one Overpass query runs in the background; public Overpass
 * servers often take 30 s or time out, so failures back off for a few minutes.
 */

const maxAgeMs = 7 * 86400000;
const retryAfterMs = 5 * 60000;
const timeoutMs = 60000;

export const overpassEndpoints = () => (process.env.CIVICSCAN_OVERPASS_URL
  || "https://maps.mail.ru/osm/tools/overpass/api/interpreter,https://overpass-api.de/api/interpreter").split(",").map((url) => url.trim()).filter(Boolean);

type Origin = "live" | "cache" | "snapshot";
type Loaded = OsmSnapshot & { origin: Origin; fetchedAt: number };
type Deps = { fetcher?: typeof fetch; dir?: string; snapshot?: OsmSnapshot | null; now?: () => number; endpoints?: string[] };

export function streetContextService({ fetcher = fetch, dir = cacheDir(), snapshot = osmSnapshot.parse(bundled), now = Date.now, endpoints = overpassEndpoints() }: Deps = {}) {
  const file = join(dir, "overpass-context.json");
  let data: Loaded | null = null;
  let diskChecked = false;
  let running: Promise<void> | null = null;
  let failedAt = 0;

  async function fromDisk() {
    if (diskChecked) return;
    diskChecked = true;
    const cached = await readFile(file, "utf8").then((text) => JSON.parse(text) as unknown).catch(() => null);
    const parsed = osmSnapshot.extend({ fetchedAt: z.number() }).safeParse(cached);
    if (parsed.success && (!data || parsed.data.fetchedAt > data.fetchedAt)) data = { ...parsed.data, origin: "cache" };
  }

  async function refresh(points: readonly ReportPoint[]) {
    const box = boxAround(points);
    for (const url of endpoints) {
      try {
        const response = await fetcher(url, {
          method: "POST", body: new URLSearchParams({ data: overpassQuery(box) }),
          headers: { "User-Agent": eopUserAgent, "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error(`Overpass returned HTTP ${response.status}`);
        const json = await response.json() as { osm3s?: { timestamp_osm_base?: string }; remark?: string };
        // Overpass reports server-side timeouts as a 200 with a remark and partial data.
        if (json.remark) throw new Error(json.remark);
        const fresh = { osmTimestamp: json.osm3s?.timestamp_osm_base ?? new Date(now()).toISOString(), bbox: box, features: parseOverpass(json), fetchedAt: now() };
        data = { ...fresh, origin: "live" };
        await mkdir(dir, { recursive: true });
        await writeFile(file, JSON.stringify(fresh)).catch(() => {});
        return;
      } catch {
        // Try the next endpoint.
      }
    }
    failedAt = now();
  }

  return {
    /** Answers immediately; may start a background refresh. */
    async lookup(points: readonly ReportPoint[]): Promise<StreetContextResponse> {
      if (!points.length) return { status: "pending", message: "No located reports to describe." };
      await fromDisk();
      const candidates: Loaded[] = [data, snapshot && { ...snapshot, origin: "snapshot" as const, fetchedAt: Date.parse(snapshot.osmTimestamp) }].filter((item): item is Loaded => !!item);
      const usable = candidates.find((item) => covers(item.bbox, points));
      const stale = !usable || now() - usable.fetchedAt > maxAgeMs;
      if (stale && !running && now() - failedAt > retryAfterMs) running = refresh(points).finally(() => { running = null; });
      if (usable) return summarizeContext(points, usable, usable.origin, !!running);
      return { status: "pending", message: failedAt && !running ? "OpenStreetMap context is unavailable right now (offline or Overpass busy). It retries in a few minutes." : "Loading OpenStreetMap context for these reports…" };
    },
    /** For tests: waits for a background refresh. */
    settled: () => running ?? Promise.resolve(),
  };
}

const shared = globalThis as typeof globalThis & { civicStreetContext?: ReturnType<typeof streetContextService> };
export const streetContext = () => shared.civicStreetContext ??= streetContextService();
