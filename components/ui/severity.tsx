import type { InfrastructureReport } from "@/lib/contracts";
import { currentPriority } from "@/lib/impact";
import { categoryLabel, severityColor } from "./labels";

type Level = InfrastructureReport["severity"]["level"];
type Status = InfrastructureReport["status"];

// Each severity has a distinct shape so it never depends on color alone:
// low = circle, moderate = triangle, high = diamond, critical = octagon.
const shapes: Record<Level, string> = {
  low: '<circle cx="8" cy="8" r="6"/>',
  moderate: '<path d="M8 1.5 15 14.5H1z"/>',
  high: '<path d="M8 1 15 8 8 15 1 8z"/>',
  critical: '<path d="M5.1 1h5.8L15 5.1v5.8L10.9 15H5.1L1 10.9V5.1z"/>',
};

export const severityLabel: Record<Level, string> = { low: "Low", moderate: "Moderate", high: "High", critical: "Critical" };
export const statusLabel: Record<Status, string> = { pending: "Pending review", reviewed: "Reviewed, unresolved", resolved: "Resolved" };

export const priorityText = (priority: number) => `Priority ${priority} out of 100`;

/** Full spoken description of a report, used by map markers. Priority uses the current formula. */
export function barrierLabel(report: Pick<InfrastructureReport, "title" | "category" | "status" | "severity" | "assumptions">) {
  return `${report.title}. ${severityLabel[report.severity.level]} severity, ${categoryLabel[report.category]}, ${priorityText(currentPriority(report))}, ${statusLabel[report.status]}.`;
}

/** SVG markup for Leaflet div icons, which take an HTML string. */
export function severityShapeSvg(level: Level) {
  return `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="${severityColor[level]}">${shapes[level]}</svg>`;
}

export function SeverityIcon({ level, size = 14 }: { level: Level; size?: number }) {
  return <svg className={`severity-icon ${level}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false" fill="currentColor"
    dangerouslySetInnerHTML={{ __html: shapes[level] }} />;
}

/** Shape plus a visible text label. */
export function SeverityBadge({ level }: { level: Level }) {
  return <span className={`pill severity ${level}`}><SeverityIcon level={level} />{severityLabel[level]} severity</span>;
}

export function SeverityLegend() {
  return <ul className="legend" aria-label="Severity key">
    {(Object.keys(shapes) as Level[]).map((level) => <li key={level}><SeverityIcon level={level} />{severityLabel[level]}</li>)}
  </ul>;
}
