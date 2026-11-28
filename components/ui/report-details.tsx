import { Clock3, ListOrdered, MapPin } from "lucide-react";
import type { InfrastructureReport } from "@/lib/contracts";
import { categoryLabel, fmt, percent, sourceLabel } from "./labels";
import { defaultPriorityConfig, explainPriority } from "@/lib/impact";
import { SeverityBadge, priorityText, severityLabel, statusLabel } from "./severity";
import { SyntheticTag } from "./synthetic-tag";

/**
 * Selected report: title, place, badges and score up front; the priority breakdown and time estimate
 * sit in disclosures so the summary reads at a glance.
 */
export function ReportDetails({ report, street }: { report: InfrastructureReport; street?: string | null }) {
  const { annual, daily, assumptions } = report.impact;
  const breakdown = explainPriority(report.assumptions, report.severity.level);
  const outdated = breakdown.priority !== report.impact.priority;
  const saturation = defaultPriorityConfig.annualMinutesAtMaximum;
  const where = street ? `ул. „${street}“` : report.location ? `${report.location.latitude.toFixed(5)}, ${report.location.longitude.toFixed(5)} · ±${fmt(report.location.accuracyM)} m` : "No map position";
  return <div className="report-detail">
    <div className="detail-head">
      <div>
        <h2>{report.title}</h2>
        <p className="card-meta"><MapPin size={14} aria-hidden="true" /> {where} · {categoryLabel[report.category]} · <time dateTime={report.createdAt}>{report.createdAt.slice(0, 10)}</time></p>
      </div>
      <p className="detail-score"><span aria-hidden="true">{breakdown.priority} / 100</span><span className="sr-only">{priorityText(breakdown.priority)}</span></p>
    </div>
    <div className="tag-row"><SeverityBadge level={report.severity.level} /><span className="pill">Status: {statusLabel[report.status]}</span><SyntheticTag report={report} />{report.source !== "synthetic" && <span className="pill">{sourceLabel[report.source]}</span>}</div>
    <p className="detail-text">{report.description}</p>
    <p className="small">{report.severity.explanation} Severity confidence {fmt(report.severity.confidence * 100)}%. Verify on site before acting.</p>
    {report.captureId && <div className="evidence">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={report.mode === "demo" ? "Synthetic capture evidence" : "Infrastructure capture evidence"} src={`/api/captures/${report.captureId}`} loading="lazy" />
    </div>}
    {report.evidence && <p className="small">{report.evidence.candidate ? "A sensor deviation accompanied this image." : "Image-only assessment."}{report.evidence.synchronization && ` GPS matched within ${report.evidence.synchronization.deltaMs} ms.`}</p>}
    {outdated && <p className="notice-inline">This saved score ({report.impact.priority}) was calculated with an earlier formula. The current formula gives {breakdown.priority}. Saving the report recalculates it.</p>}
    <details className="priority-box">
      <summary className="inline"><ListOrdered size={17} aria-hidden="true" /> Why priority {breakdown.priority}?</summary>
      <ul aria-label={`Contributions to ${priorityText(breakdown.priority)}`}>
        <li><span>Accessibility impact <small>{percent(breakdown.accessibility.weight)} × {fmt(breakdown.accessibility.input, 2)}</small></span><b>{breakdown.accessibility.points} pts</b></li>
        <li><span>Physical severity <small>{percent(breakdown.severity.weight)} × {severityLabel[report.severity.level]} ({fmt(breakdown.severity.input, 2)})</small></span><b>{breakdown.severity.points} pts</b></li>
        <li><span>Disruption <small>{percent(breakdown.disruption.weight)} × {fmt(Math.min(annual.personMinutes, saturation))} of {fmt(saturation)} annual person-minutes{annual.personMinutes > saturation ? " (capped)" : ""}</small></span><b>{breakdown.disruption.points} pts</b></li>
        {breakdown.safetyFloorPoints > 0 && <li><span>Safety minimum <small>critical with accessibility impact ≥ {defaultPriorityConfig.safetyFloor?.minimumAccessibility} is raised to {defaultPriorityConfig.safetyFloor?.score}</small></span><b>+{breakdown.safetyFloorPoints} pts</b></li>}
        <li className="total"><span>Total</span><b>{breakdown.priority} / 100</b></li>
      </ul>
      <p className="small">Weights are a team assumption, not a validated model. Confidence is reported separately and does not change priority (estimate confidence {fmt(assumptions.confidence * 100)}%).</p>
    </details>
    <details className="impact-box">
      <summary className="inline"><Clock3 size={17} aria-hidden="true" /> Time lost: ≈{fmt(annual.personHours)} person-hours a year (estimate)</summary>
      <p>{fmt(daily.personMinutes)} person-minutes a day · {fmt(annual.personDays, 2)} person-days a year</p>
      <p className="small">Assumes {fmt(assumptions.peoplePerDay)} people a day, {fmt(assumptions.delaySeconds)} s delay, {assumptions.daysPerYear} days a year.</p>
    </details>
  </div>;
}
