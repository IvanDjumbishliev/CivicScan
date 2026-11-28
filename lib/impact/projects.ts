import { z } from "zod";
import { streetKey } from "@/lib/impact/public-projects/streets";

/**
 * Public procurement records (ЦАИС ЕОП open data) matched to the street of a barrier report.
 *
 * These are a separate record type: they have no demo/live mode, severity or impact estimate and
 * never enter barrier metrics or the priority queue. Every record links back to its official source.
 * Shared by the /api/projects route and the browser, so this module has no Node-only imports.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const point = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) });
const webUrl = z.string().url().refine((value) => /^https?:\/\//.test(value), "Only web links are allowed");

export const publicProject = z.object({
  id: z.string().min(1).max(200),
  kind: z.enum(["tender", "contract"]),
  title: z.string().min(1).max(2000),
  buyer: z.string().min(1).max(300),
  supplier: z.string().max(300).nullable(),
  /** Day the record appeared in ЦАИС ЕОП open data (YYYY-MM-DD). */
  publishedOn: day,
  uniqueNumber: z.string().max(60).nullable(),
  contractType: z.string().max(60).nullable(),
  /** Stated value in euro; null when not published or not in euro. */
  valueEur: z.number().nonnegative().nullable(),
  euFunded: z.boolean().nullable(),
  program: z.string().max(300).nullable(),
  /** Reported streets this record names, as written in the record (e.g. "Александровска", № "120"). */
  streets: z.array(z.object({ name: z.string().min(1).max(120), number: z.string().max(20).nullable() })).min(1).max(20),
  /** Geocoded from the record's first matched address by OpenStreetMap, within a few km of the
   *  matched reports; null when it could not be located. */
  location: point.nullable(),
  locationPrecision: z.enum(["address", "street"]).nullable(),
  /** Barrier reports whose street this record names. */
  matchedReportIds: z.array(z.string()).max(100),
  /** Procurement page in ЦАИС ЕОП, when the record has a tender ID. */
  sourceUrl: webUrl.nullable(),
  /** Official open-data folder the record was read from. */
  dataUrl: webUrl,
});
export type PublicProject = z.infer<typeof publicProject>;

export const streetLookup = z.object({ reportId: z.string(), street: z.string().nullable() });
export type StreetLookup = z.infer<typeof streetLookup>;

export const projectsResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("indexing"), done: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
  z.object({
    status: z.literal("ready"),
    source: z.object({
      name: z.string(), url: webUrl, city: z.string(), from: day.nullable(), to: day.nullable(),
      daysScanned: z.number().int().nonnegative(), failedDays: z.array(day), regionRecords: z.number().int().nonnegative(),
    }),
    streets: z.array(streetLookup),
    projects: z.array(publicProject),
  }),
]);
export type ProjectsResponse = z.infer<typeof projectsResponse>;
export type ReadyProjects = Extract<ProjectsResponse, { status: "ready" }>;

export const projectKindLabel: Record<PublicProject["kind"], string> = { tender: "Procurement announced", contract: "Contract awarded" };
export const maxPointsPerRequest = 25;

export type ReportPoint = { id: string; latitude: number; longitude: number };

/** Query string for /api/projects: one `near=<reportId>:<lat>,<lon>` per report. */
export function projectsQuery(points: readonly ReportPoint[]) {
  const params = new URLSearchParams();
  for (const item of points.slice(0, maxPointsPerRequest)) params.append("near", `${item.id}:${item.latitude.toFixed(6)},${item.longitude.toFixed(6)}`);
  return params.toString();
}

/** Parses `near` values from untrusted query parameters, dropping malformed ones. */
export function parseNear(values: readonly string[]): ReportPoint[] {
  const points: ReportPoint[] = [];
  for (const value of values.slice(0, maxPointsPerRequest)) {
    const match = /^([A-Za-z0-9_-]{1,80}):(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(value);
    if (!match) continue;
    const latitude = Number(match[2]);
    const longitude = Number(match[3]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) points.push({ id: match[1], latitude, longitude });
  }
  return points;
}

/** Records whose street matches one report, in display order (see rankProjects). */
export function projectsForReport(projects: readonly PublicProject[], reportId: string, flags?: ReadonlyMap<string, ReviewFlag>) {
  return rankProjects(projects.filter((project) => project.matchedReportIds.includes(reportId)), flags);
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * When a contracted street also carries several open barrier reports, the UI shows a neutral prompt
 * to review the work. It is a count, not a finding: the contract may cover different work.
 */
export type ReviewFlagConfig = {
  /** Open barrier reports needed on the contract's street (or nearby) to show the flag. */
  minOpenReports: number;
  /** Open reports within this distance of the contract's mapped position also count. */
  nearbyRadiusM: number;
};
export const defaultReviewFlag: ReviewFlagConfig = { minOpenReports: 2, nearbyRadiusM: 150 };
export const reviewFlagLabel = "High barrier count on contracted street — review work";

export type ReviewFlag = { openReports: number; reportIds: string[] };
type FlagReport = { id: string; status: string; location: { latitude: number; longitude: number } | null };

/** Flags awarded contracts whose street or surroundings hold at least `minOpenReports` open barrier reports. */
export function reviewFlags(projects: readonly PublicProject[], reports: readonly FlagReport[], config: ReviewFlagConfig = defaultReviewFlag): Map<string, ReviewFlag> {
  const open = reports.filter((report) => report.status !== "resolved");
  const flags = new Map<string, ReviewFlag>();
  for (const project of projects) {
    if (project.kind !== "contract") continue;
    const ids = new Set(open.filter((report) => project.matchedReportIds.includes(report.id)).map(({ id }) => id));
    if (project.location) {
      for (const report of open) {
        if (report.location && distanceKm(report.location, project.location) * 1000 <= config.nearbyRadiusM) ids.add(report.id);
      }
    }
    if (ids.size >= config.minOpenReports) flags.set(project.id, { openReports: ids.size, reportIds: [...ids].sort() });
  }
  return flags;
}

/** Display order: flagged contracts first, then highest stated value, then newest. */
export function rankProjects(projects: readonly PublicProject[], flags: ReadonlyMap<string, ReviewFlag> = new Map()) {
  return [...projects].sort((a, b) => Number(flags.has(b.id)) - Number(flags.has(a.id))
    || (b.valueEur ?? -1) - (a.valueEur ?? -1) || b.publishedOn.localeCompare(a.publishedOn));
}

/**
 * "Not done" signal for one open report: public money is on record for its street (a matched ЦАИС ЕОП
 * record) while more than one open barrier report sits on the same street or within the review radius.
 * A street-level prompt to verify on site; it is not a legal or completion verdict.
 */
export type NotDoneSignal = {
  street: string | null;
  /** Records whose street matches this report, in display order. */
  projects: PublicProject[];
  /** Open reports on the same street or within `nearbyRadiusM`, this one included. */
  nearbyOpen: number;
  /** Matched record AND more than one nearby open report AND this report is not resolved. */
  red: boolean;
};

export function notDoneSignal(report: FlagReport, reports: readonly FlagReport[], data: Pick<ReadyProjects, "streets" | "projects">, flags?: ReadonlyMap<string, ReviewFlag>, config: ReviewFlagConfig = defaultReviewFlag): NotDoneSignal {
  const streetOf = (id: string) => data.streets.find((item) => item.reportId === id)?.street ?? null;
  const street = streetOf(report.id);
  const key = street ? streetKey(street) : null;
  const nearbyOpen = reports.filter((other) => other.status !== "resolved" && (other.id === report.id
    || (key !== null && streetKey(streetOf(other.id) ?? "") === key)
    || (!!report.location && !!other.location && distanceKm(report.location, other.location) * 1000 <= config.nearbyRadiusM))).length;
  const projects = projectsForReport(data.projects, report.id, flags);
  return { street, projects, nearbyOpen, red: report.status !== "resolved" && projects.length > 0 && nearbyOpen > 1 };
}
