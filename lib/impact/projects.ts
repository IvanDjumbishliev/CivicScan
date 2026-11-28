import { z } from "zod";

/**
 * EU / public infrastructure projects shown as map context next to barrier observations.
 *
 * Projects are a separate record type: they have no demo/live mode, no severity, no impact estimate
 * and never enter barrier metrics or the priority queue. Every project says where it came from:
 * "external" for records loaded from a configured public endpoint, "sample" for the bundled
 * illustrative records used when no endpoint is configured or it cannot be reached.
 */

export const projectStatuses = ["proposed", "planned", "in_progress", "finished"] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export type ProjectOrigin = "external" | "sample";

export type PublicProject = {
  id: string;
  title: string;
  /** Coordinates when the source publishes them; null keeps the project in the list but off the map. */
  location: { latitude: number; longitude: number } | null;
  /** Free-text place description from the source, e.g. a street or district. */
  locationLabel: string | null;
  /** Funding programme or fund as stated by the source. */
  program: string | null;
  /** Null when the source does not state a status. */
  status: ProjectStatus | null;
  summary: string | null;
  /** Accessibility work the source says the project covers. */
  accessibilityScope: string | null;
  /** Null means the source did not publish a budget. */
  budgetEur: number | null;
  budgetKind: "contract" | "ceiling" | "unknown" | null;
  /** Only http(s) links are kept. */
  sourceUrl: string | null;
  sourceLabel: string;
  origin: ProjectOrigin;
};

export type ProjectLoadResult = {
  origin: ProjectOrigin;
  projects: PublicProject[];
  /** External records that failed validation and were skipped. */
  rejected: number;
  /** Plain-language explanation of what is shown, suitable for a status message. */
  notice: string;
};

export const projectStatusLabel: Record<ProjectStatus, string> = {
  proposed: "Proposed", planned: "Planned", in_progress: "In progress", finished: "Finished",
};
export const projectOriginLabel: Record<ProjectOrigin, string> = {
  external: "External public record", sample: "Illustrative sample",
};

/** Maximum number of external records accepted from one response. */
export const maxExternalProjects = 500;
const fetchTimeoutMs = 8000;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((value) => value || null);

/**
 * Accepts the `project` record proposed in data_contract.json (snake_case) plus optional
 * `program` / `fund`, `summary` and `title` fields. Unknown fields are ignored.
 */
const rawProject = z.object({
  id: z.union([text(120), z.number().int().nonnegative().transform(String)]),
  name: text(200).optional(),
  title: text(200).optional(),
  location: optionalText(200),
  lat: z.number().min(-90).max(90).nullish(),
  lon: z.number().min(-180).max(180).nullish(),
  budget_eur: z.number().nonnegative().finite().nullish(),
  budget_kind: z.enum(["contract", "ceiling", "unknown"]).nullish(),
  accessibility_scope: optionalText(500),
  status: z.enum(projectStatuses).nullish(),
  program: optionalText(200),
  fund: optionalText(200),
  summary: optionalText(1000),
  source_url: z.string().trim().max(2000).nullish(),
}).refine((value) => value.name || value.title, { message: "A project needs a name or title" });

function safeUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function hostLabel(url: string) {
  try { return new URL(url).host; } catch { return "configured endpoint"; }
}

/** Validates untrusted project data. Accepts a bare array or an object with a `projects` array. */
export function normalizeProjects(data: unknown, origin: ProjectOrigin, sourceLabel: string): { projects: PublicProject[]; rejected: number } {
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { projects?: unknown }).projects) ? (data as { projects: unknown[] }).projects : null;
  if (!list) return { projects: [], rejected: 0 };
  const projects: PublicProject[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const item of list.slice(0, maxExternalProjects)) {
    const parsed = rawProject.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) { rejected++; continue; }
    const value = parsed.data;
    seen.add(value.id);
    const hasPoint = typeof value.lat === "number" && typeof value.lon === "number";
    projects.push({
      id: value.id,
      title: (value.title ?? value.name)!,
      location: hasPoint ? { latitude: value.lat!, longitude: value.lon! } : null,
      locationLabel: value.location,
      program: value.program ?? value.fund,
      status: value.status ?? null,
      summary: value.summary,
      accessibilityScope: value.accessibility_scope,
      budgetEur: value.budget_eur ?? null,
      budgetKind: value.budget_kind ?? null,
      sourceUrl: safeUrl(value.source_url),
      sourceLabel,
      origin,
    });
  }
  return { projects, rejected: rejected + Math.max(0, list.length - maxExternalProjects) };
}

const sampleNote = "Illustrative placeholder used to demonstrate the project layer. It does not describe a real project, budget or schedule.";

/**
 * Bundled fallback. These records are invented for the demo and say so in every visible field;
 * they use no real project names, budgets or source links.
 */
export const sampleProjects: readonly PublicProject[] = [
  { id: "sample-project-1", title: "Sample project: step-free crossings", location: { latitude: 42.496, longitude: 27.474 }, locationLabel: "Central Burgas (approximate)", program: "EU cohesion funding (illustrative label)", status: "planned", summary: sampleNote, accessibilityScope: "Curb ramps and tactile paving at crossings", budgetEur: null, budgetKind: null, sourceUrl: null, sourceLabel: "CivicScan sample dataset", origin: "sample" },
  { id: "sample-project-2", title: "Sample project: pedestrian street resurfacing", location: { latitude: 42.4985, longitude: 27.472 }, locationLabel: "Central Burgas (approximate)", program: "Municipal budget (illustrative label)", status: "in_progress", summary: sampleNote, accessibilityScope: "Even walking surface along a pedestrian street", budgetEur: null, budgetKind: null, sourceUrl: null, sourceLabel: "CivicScan sample dataset", origin: "sample" },
  { id: "sample-project-3", title: "Sample project: accessible transport stops", location: { latitude: 42.4905, longitude: 27.47 }, locationLabel: "Near the station (approximate)", program: "EU regional development funding (illustrative label)", status: "proposed", summary: sampleNote, accessibilityScope: "Raised boarding areas and audible stop announcements", budgetEur: null, budgetKind: null, sourceUrl: null, sourceLabel: "CivicScan sample dataset", origin: "sample" },
  { id: "sample-project-4", title: "Sample project: seafront lighting renewal", location: { latitude: 42.502, longitude: 27.484 }, locationLabel: "Seafront (approximate)", program: "Municipal budget (illustrative label)", status: "finished", summary: sampleNote, accessibilityScope: null, budgetEur: null, budgetKind: null, sourceUrl: null, sourceLabel: "CivicScan sample dataset", origin: "sample" },
];

function sample(notice: string): ProjectLoadResult {
  return { origin: "sample", projects: [...sampleProjects], rejected: 0, notice };
}

/** The configured public project endpoint, if any (inlined into the client bundle at build time). */
export const configuredProjectsUrl = () => process.env.NEXT_PUBLIC_CIVICSCAN_PROJECTS_URL?.trim() || null;

/**
 * Loads projects from a public JSON endpoint and falls back to the illustrative sample whenever no
 * endpoint is configured, the request fails, or the response holds no valid records. Never throws
 * except when the caller aborts.
 */
export async function loadProjects({ url = configuredProjectsUrl(), fetcher = fetch, signal }: { url?: string | null; fetcher?: typeof fetch; signal?: AbortSignal } = {}): Promise<ProjectLoadResult> {
  const endpoint = safeUrl(url);
  if (!url) return sample("Showing illustrative sample projects. No public project data source is configured.");
  if (!endpoint) return sample("The configured project data address is not a web URL. Showing illustrative sample projects instead.");
  const host = hostLabel(endpoint);
  try {
    const timeout = AbortSignal.timeout(fetchTimeoutMs);
    const response = await fetcher(endpoint, { headers: { Accept: "application/json" }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, cache: "no-store" });
    if (!response.ok) return sample(`Public project data from ${host} is unavailable (HTTP ${response.status}). Showing illustrative sample projects instead.`);
    const { projects, rejected } = normalizeProjects(await response.json(), "external", host);
    if (!projects.length) return sample(`Public project data from ${host} contained no valid records. Showing illustrative sample projects instead.`);
    const skipped = rejected ? ` Skipped ${rejected} invalid record${rejected === 1 ? "" : "s"}.` : "";
    return { origin: "external", projects, rejected, notice: `Showing ${projects.length} public project record${projects.length === 1 ? "" : "s"} from ${host}.${skipped}` };
  } catch (error) {
    if (signal?.aborted) throw error;
    return sample(`Public project data from ${host} could not be loaded. Showing illustrative sample projects instead.`);
  }
}
