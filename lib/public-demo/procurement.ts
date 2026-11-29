import { repository } from "@/lib/database";
import { parseNear, type ReadyProjects, type ReportPoint } from "@/lib/impact/projects";
import { publicDemoReports } from "./reports";

const registry = "https://app.eop.bg/";
const projectId = "synthetic-procurement-aleksandrovska";
const reportId = "public-burgas-003";
const street = "Александровска";

export function publicDemoPoints(request: Request): ReportPoint[] {
  const query = new URL(request.url).searchParams.getAll("near");
  const ids = new Set(parseNear(query).map(({ id }) => id));
  // Use seeded coordinates even when a caller supplies different coordinates for a valid ID.
  return publicDemoReports(repository()).flatMap(({ id, location }) => (
    ids.has(id) && location ? [{ id, latitude: location.latitude, longitude: location.longitude }] : []
  ));
}

export function publicDemoProcurement(points: readonly ReportPoint[]): ReadyProjects {
  const match = points.find(({ id }) => id === reportId);
  return {
    status: "ready",
    source: {
      name: "Synthetic procurement examples", url: registry, city: "Burgas", from: null, to: null,
      daysScanned: 0, failedDays: [], regionRecords: 1,
    },
    streets: points.map(({ id }) => ({ reportId: id, street: id === reportId ? street : null })),
    projects: match ? [{
      id: projectId, kind: "contract", title: "Synthetic example: sidewalk improvements on Aleksandrovska",
      buyer: "Demo municipality", supplier: null, publishedOn: "2026-11-28",
      uniqueNumber: null, contractType: "Illustrative works contract", valueEur: 25000,
      euFunded: null, program: null, streets: [{ name: street, number: null }],
      location: { latitude: match.latitude, longitude: match.longitude }, locationPrecision: null,
      matchedReportIds: [reportId], sourceUrl: null, dataUrl: registry,
    }] : [],
  };
}
