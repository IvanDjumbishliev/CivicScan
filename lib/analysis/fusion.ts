import type { InfrastructureReport, LocationSample } from "@/lib/contracts";

function distance(a: LocationSample | NonNullable<InfrastructureReport["location"]>, b: NonNullable<InfrastructureReport["location"]>) {
  const rad = Math.PI / 180;
  const h = Math.sin((a.latitude - b.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((a.longitude - b.longitude) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Reports of one category in one scan this close in time are treated as the same barrier. */
export const sameBarrierMs = 60000;

export function nearbyReport(report: InfrastructureReport, reports: InfrastructureReport[]) {
  return reports.find((other) =>
    other.mode === report.mode && (
      (report.captureId !== null && other.captureId === report.captureId) ||
      // A device keeps photographing the same barrier while the wearer stands at it, often without a GPS fix.
      (report.sessionId !== null && other.sessionId === report.sessionId && other.category === report.category
        && Math.abs(Date.parse(other.createdAt) - Date.parse(report.createdAt)) < sameBarrierMs) ||
      (other.status !== "resolved" && other.category === report.category && !!report.location && !!other.location
        && report.location.accuracyM <= 20 && other.location.accuracyM <= 20
        && Math.abs(Date.parse(other.createdAt) - Date.parse(report.createdAt)) < 86400000
        && distance(report.location, other.location) <= 15)
    ));
}
