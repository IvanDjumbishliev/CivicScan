import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Reader for the official ЦАИС ЕОП daily open data published by the Bulgarian Public Procurement
 * Agency at https://storage.eop.bg/open-data-YYYY-MM-DD/ (an S3 bucket listing per day). Each day
 * holds JSON files for procurements ("поръчки"), contracts ("договори"), annexes and OCDS notices.
 * This reader uses the procurement and contract files and keeps only records for the configured
 * city, so the cached index stays small.
 */

export const eopBase = "https://storage.eop.bg";
export const eopUserAgent = "CivicScan/0.1 (hackathon prototype; pedestrian accessibility audit)";

export type EopKind = "tender" | "contract";

/** Compact procurement record kept in the index. */
export type EopRecord = {
  kind: EopKind;
  /** Publication day of the open-data folder (YYYY-MM-DD). */
  day: string;
  noticeId: number | null;
  tenderId: number | null;
  lot: string | null;
  uniqueNumber: string | null;
  title: string;
  buyer: string;
  contractType: string | null;
  valueAmount: number | null;
  currency: string | null;
  euFunded: boolean | null;
  program: string | null;
  executionNuts: string | null;
  supplier: string | null;
};

export type EopRegion = {
  /** Case-insensitive city name that must appear in the buyer name or the record text. */
  city: string;
};

export const defaultRegion: EopRegion = { city: "Бургас" };

type Fetcher = typeof fetch;
type Raw = Record<string, unknown>;

const str = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const int = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) ? value : null;
const yesNo = (value: unknown) => value === "Да" ? true : value === "Не" ? false : null;

/** Parses Bulgarian decimal strings such as "1261577,18". */
export function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

export function toRecord(raw: Raw, kind: EopKind, day: string): EopRecord | null {
  const title = kind === "contract"
    ? str(raw.contractSubject) ?? str(raw.tenderName)
    : str(raw.lotTenderName) ? `${str(raw.subject) ?? ""} – ${str(raw.lotTenderName)}` : str(raw.subject);
  const buyer = str(raw.buyerName);
  if (!title || !buyer) return null;
  const euFunded = yesNo(raw.isEuFunded);
  return {
    kind, day, title, buyer,
    noticeId: int(raw.noticeId), tenderId: int(raw.tenderId), lot: str(raw.lotIdentifier), uniqueNumber: str(raw.uniqueProcurementNumber),
    contractType: str(raw.typeOfContract),
    valueAmount: parseAmount(kind === "contract" ? raw.contractValue ?? raw.estimatedValue : raw.estimatedValue),
    currency: str(kind === "contract" ? raw.contractCurrency ?? raw.currency : raw.currency),
    euFunded, program: euFunded ? str(raw.europeanProgram) : null,
    executionNuts: str(raw.executionPlaceNuts), supplier: kind === "contract" ? str(raw.supplierName) : null,
  };
}

/** True when the buyer or the record text names the configured city. */
export function inRegion(record: Pick<EopRecord, "buyer" | "title">, region: EopRegion = defaultRegion) {
  const city = region.city.toLocaleLowerCase("bg");
  return record.buyer.toLocaleLowerCase("bg").includes(city) || record.title.toLocaleLowerCase("bg").includes(city);
}

function kindOf(key: string): EopKind | null {
  if (key.includes("договори")) return "contract";
  if (key.includes("поръчки")) return "tender";
  return null;
}

const dayUrl = (day: string) => `${eopBase}/open-data-${day}/`;
export const dataFileUrl = (day: string, key: string) => dayUrl(day) + encodeURIComponent(key);

/** Reads one day: returns region records, or null when the day is not (yet) published. */
export async function readDay(day: string, { fetcher = fetch, region = defaultRegion, timeoutMs = 60000 }: { fetcher?: Fetcher; region?: EopRegion; timeoutMs?: number } = {}): Promise<EopRecord[] | null> {
  const listing = await fetcher(dayUrl(day), { headers: { "User-Agent": eopUserAgent }, signal: AbortSignal.timeout(timeoutMs) });
  if (listing.status === 404 || listing.status === 403) return null;
  if (!listing.ok) throw new Error(`ЦАИС ЕОП listing for ${day} returned HTTP ${listing.status}`);
  const xml = await listing.text();
  if (!xml.includes("<ListBucketResult")) return null;
  const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1].replaceAll("&amp;", "&"));
  const files = keys.flatMap((key) => { const kind = kindOf(key); return kind && key.endsWith(".json") ? [{ key, kind }] : []; });
  if (!files.length) return null;
  const records: EopRecord[] = [];
  for (const { key, kind } of files) {
    const response = await fetcher(dataFileUrl(day, key), { headers: { "User-Agent": eopUserAgent }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`ЦАИС ЕОП file for ${day} returned HTTP ${response.status}`);
    const data: unknown = await response.json();
    if (!Array.isArray(data)) continue;
    for (const raw of data) {
      if (!raw || typeof raw !== "object") continue;
      const record = toRecord(raw as Raw, kind, day);
      if (record && inRegion(record, region)) records.push(record);
    }
  }
  return records;
}

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The `count` days before `today`, newest first. Today's folder is published the next morning. */
export function recentDays(count: number, today = new Date()) {
  return Array.from({ length: count }, (_, i) => isoDay(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1 - i))));
}

export const cacheDir = () => process.env.CIVICSCAN_EOP_CACHE_DIR || join(tmpdir(), "civicscan-eop-cache");

export type IndexState = {
  status: "idle" | "indexing" | "ready";
  done: number;
  total: number;
  failedDays: string[];
  records: EopRecord[];
  from: string | null;
  to: string | null;
  builtAt: number | null;
};

/**
 * Builds the region index over the last `days` days. Past days are immutable, so each day is cached
 * on disk after it is read; only days missing from the cache are downloaded.
 */
export async function buildIndex(state: IndexState, { days, fetcher = fetch, region = defaultRegion, concurrency = 6, today = new Date(), dir = cacheDir() }: {
  days: number; fetcher?: Fetcher; region?: EopRegion; concurrency?: number; today?: Date; dir?: string;
}) {
  const list = recentDays(days, today);
  const recentCutoff = isoDay(new Date(today.getTime() - 3 * 86400000));
  await mkdir(dir, { recursive: true });
  const results = new Map<string, EopRecord[]>();
  const failed: string[] = [];
  Object.assign(state, { status: "indexing", done: 0, total: list.length });
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const day = list[next++];
      const file = join(dir, `${region.city}-${day}.json`);
      try {
        const cached = await readFile(file, "utf8").then((text) => JSON.parse(text) as EopRecord[]).catch(() => null);
        if (cached) results.set(day, cached);
        else {
          const records = await readDay(day, { fetcher, region });
          if (records) results.set(day, records);
          // Recent days may still be published or corrected; cache only settled days.
          if (records && day < recentCutoff) await writeFile(file, JSON.stringify(records));
          if (!records && day < recentCutoff) await writeFile(file, "[]");
        }
      } catch {
        failed.push(day);
      } finally {
        state.done++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  Object.assign(state, {
    status: "ready", records: list.flatMap((day) => results.get(day) ?? []), failedDays: failed.sort(),
    from: list.at(-1) ?? null, to: list[0] ?? null, builtAt: Date.now(),
  });
  return state;
}
