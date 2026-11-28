import type { PublicProject, ReadyProjects, ReportPoint, StreetLookup } from "@/lib/impact/projects";
import { buildIndex, defaultRegion, eopBase, type EopRecord, type EopRegion, type IndexState } from "./eop";
import { nominatimGeocoder, type Geocoder } from "./geocode";
import { mentionsOfStreet, streetKey } from "./streets";

const maxGeocodedRecords = 30;
/** Geocoded positions farther than this from every matched report are treated as wrong hits. */
const maxGeocodeDistanceKm = 5;

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const indexMaxAgeMs = 6 * 60 * 60 * 1000;

export const indexDays = () => {
  const days = Number(process.env.CIVICSCAN_EOP_DAYS || 365);
  return Number.isSafeInteger(days) && days >= 1 && days <= 1100 ? days : 365;
};

type Shared = { state: IndexState; running: Promise<IndexState> | null; geocoder: Geocoder | null };
const shared = globalThis as typeof globalThis & { civicProjects?: Shared };
const store = () => shared.civicProjects ??= {
  state: { status: "idle", done: 0, total: 0, failedDays: [], records: [], from: null, to: null, builtAt: null }, running: null, geocoder: null,
};

/** Starts (or refreshes) the background index build and returns its current state. */
export function ensureIndex(): IndexState {
  const shared = store();
  const stale = shared.state.builtAt !== null && Date.now() - shared.state.builtAt > indexMaxAgeMs;
  if (!shared.running && (shared.state.status === "idle" || stale)) {
    // A refresh keeps serving the previous index; only the first build reports progress.
    const next: IndexState = stale ? { ...shared.state } : shared.state;
    shared.running = buildIndex(next, { days: indexDays() }).then((built) => {
      shared.state = built;
      return built;
    }).finally(() => { shared.running = null; });
    if (!stale) shared.state = next;
  }
  return shared.state;
}

export const geocoder = () => store().geocoder ??= nominatimGeocoder();

const sourceUrl = (record: EopRecord) => record.tenderId === null ? null : `https://app.eop.bg/today/${record.tenderId}`;

/**
 * Matches procurement records to the street at each report's location. Pure apart from the injected
 * geocoder, so it can be tested without network access.
 */
export async function matchProjects(points: readonly ReportPoint[], index: IndexState, { geocode, region = defaultRegion }: { geocode: Geocoder; region?: EopRegion }): Promise<ReadyProjects> {
  const streets: StreetLookup[] = [];
  for (const item of points) {
    const street = await geocode.streetAt(item).catch(() => null);
    streets.push({ reportId: item.id, street });
  }
  const byKey = new Map<string, string[]>();
  for (const { reportId, street } of streets) {
    const key = street && streetKey(street);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), reportId]);
  }

  const projects = new Map<string, PublicProject>();
  for (const record of index.records) {
    for (const [, reportIds] of byKey) {
      const street = streets.find((item) => item.reportId === reportIds[0])!.street!;
      const cityBuyer = record.buyer.toLocaleLowerCase("bg").includes(region.city.toLocaleLowerCase("bg"));
      const [mention] = mentionsOfStreet(record.title, street, { city: region.city, cityBuyer });
      if (!mention) continue;
      const id = `${record.kind}-${record.noticeId ?? record.uniqueNumber ?? record.title.slice(0, 40)}-${record.lot ?? "0"}`;
      const existing = projects.get(id);
      if (existing) {
        existing.matchedReportIds = [...new Set([...existing.matchedReportIds, ...reportIds])];
        if (!existing.streets.some((item) => streetKey(item.name) === streetKey(mention.name))) existing.streets.push({ name: mention.name, number: mention.number });
        continue;
      }
      projects.set(id, {
        id, kind: record.kind, title: record.title, buyer: record.buyer, supplier: record.supplier, publishedOn: record.day,
        uniqueNumber: record.uniqueNumber, contractType: record.contractType,
        valueEur: record.currency === "EUR" && record.valueAmount !== null && record.valueAmount > 0 ? record.valueAmount : null,
        euFunded: record.euFunded, program: record.program, streets: [{ name: mention.name, number: mention.number }],
        location: null, locationPrecision: null, matchedReportIds: reportIds, sourceUrl: sourceUrl(record),
        dataUrl: `${eopBase}/open-data-${record.day}/`,
      });
    }
  }

  const list = [...projects.values()].sort((a, b) => b.publishedOn.localeCompare(a.publishedOn));
  for (const project of list.slice(0, maxGeocodedRecords)) {
    // Prefer a mention with a house number: it locates the actual site rather than the whole street.
    const target = project.streets.find((item) => item.number) ?? project.streets[0];
    const found = await geocode.locate({ street: target.name, number: target.number, city: region.city }).catch(() => null);
    const near = found && points.some((item) => project.matchedReportIds.includes(item.id) && distanceKm(item, found) <= maxGeocodeDistanceKm);
    if (found && near) {
      project.location = { latitude: found.latitude, longitude: found.longitude };
      project.locationPrecision = found.precision;
    }
  }

  return {
    status: "ready",
    source: {
      name: "ЦАИС ЕОП open data (Public Procurement Agency)", url: `${eopBase}/`, city: region.city, from: index.from, to: index.to,
      daysScanned: index.total - index.failedDays.length, failedDays: index.failedDays, regionRecords: index.records.length,
    },
    streets,
    projects: list,
  };
}

