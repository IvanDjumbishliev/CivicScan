import { Camera, Clock3, ListOrdered, MapPin } from "lucide-react";
import type { InfrastructureReport } from "@/lib/contracts";
import { categoryLabel, fmt, percent, sourceLabel } from "./labels";
import { defaultPriorityConfig, explainPriority } from "@/lib/impact";
import { SeverityBadge, priorityText, severityLabel, statusLabel } from "./severity";
import { SyntheticTag } from "./synthetic-tag";

export function ReportDetails({ report }: { report: InfrastructureReport }) {
  const { annual, daily, assumptions } = report.impact;
  const breakdown = explainPriority(report.assumptions, report.severity.level);
  const outdated = breakdown.priority !== report.impact.priority;
  const saturation = defaultPriorityConfig.annualMinutesAtMaximum;
  return <div className="report-detail">
    <div className="tag-row"><SeverityBadge level={report.severity.level} /><span className="pill">Status: {statusLabel[report.status]}</span><SyntheticTag report={report} />{report.source !== "synthetic" && <span className="pill">{sourceLabel[report.source]}</span>}</div>
    <h2>{report.title}</h2>
    <p>{report.description}</p>
    <dl className="details-grid">
      <div><dt>Category</dt><dd>{categoryLabel[report.category]}</dd></div>
      <div><dt>Priority</dt><dd><span aria-hidden="true">{breakdown.priority} / 100</span><span className="sr-only">{priorityText(breakdown.priority)}</span></dd></div>
      <div><dt>Reported</dt><dd><time dateTime={report.createdAt}>{report.createdAt.replace("T", " ").slice(0, 16)} UTC</time></dd></div>
      <div><dt>Severity confidence</dt><dd>{fmt(report.severity.confidence * 100)}%</dd></div>
    </dl>
    <p>{report.severity.explanation}</p>
    <p className="inline"><MapPin size={17} />{report.location ? `${report.location.latitude.toFixed(5)}, ${report.location.longitude.toFixed(5)} · ±${fmt(report.location.accuracyM)} m` : "Location unresolved"}</p>
    {report.evidence && <p>{report.evidence.candidate ? "A sensor deviation accompanied this image." : "Image-only assessment."} {report.evidence.synchronization && `Location sample delta ${report.evidence.synchronization.deltaMs} ms (±${report.evidence.synchronization.timeUncertaintyMs} ms clock allowance).`}</p>}
    {report.captureId ? <div className="evidence">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={report.mode === "demo" ? "Synthetic capture evidence" : "Infrastructure capture evidence"} src={`/api/captures/${report.captureId}`} loading="lazy" />
    </div> : <p className="inline"><Camera size={17} /> No image attached</p>}
    <div className="priority-box">
      <h3 className="inline"><ListOrdered size={18} /> Priority breakdown</h3>
      {outdated && <p className="notice-inline">This saved score ({report.impact.priority}) was calculated with an earlier formula. The current formula gives {breakdown.priority}. Saving the report recalculates it.</p>}
      <ul aria-label={`Contributions to ${priorityText(breakdown.priority)}`}>
        <li><span>Accessibility impact <small>{percent(breakdown.accessibility.weight)} × {fmt(breakdown.accessibility.input, 2)}</small></span><b>{breakdown.accessibility.points} pts</b></li>
        <li><span>Physical severity <small>{percent(breakdown.severity.weight)} × {severityLabel[report.severity.level]} ({fmt(breakdown.severity.input, 2)})</small></span><b>{breakdown.severity.points} pts</b></li>
        <li><span>Disruption <small>{percent(breakdown.disruption.weight)} × {fmt(Math.min(annual.personMinutes, saturation))} of {fmt(saturation)} annual person-minutes{annual.personMinutes > saturation ? " (capped)" : ""}</small></span><b>{breakdown.disruption.points} pts</b></li>
        {breakdown.safetyFloorPoints > 0 && <li><span>Safety minimum <small>critical severity with accessibility impact of at least {defaultPriorityConfig.safetyFloor?.minimumAccessibility} is raised to {defaultPriorityConfig.safetyFloor?.score}</small></span><b>+{breakdown.safetyFloorPoints} pts</b></li>}
        <li className="total"><span>Total</span><b>{breakdown.priority} / 100</b></li>
      </ul>
      <p className="small">Weights are a team assumption, not a validated model. Confidence is reported separately and does not change priority: severity confidence {fmt(report.severity.confidence * 100)}%, estimate confidence {fmt(assumptions.confidence * 100)}%.</p>
    </div>
    <details className="impact-box">
      <summary className="inline"><Clock3 size={18} /> Estimated time lost (assumption-based)</summary>
      <p><strong>{fmt(annual.personHours)} person-hours</strong> per year</p>
      <p>{fmt(daily.personMinutes)} person-minutes per day · {fmt(annual.personMinutes)} person-minutes · {fmt(annual.personDays, 2)} person-days · {fmt(annual.personYears, 4)} person-years per year</p>
      <p>Assumes {fmt(assumptions.peoplePerDay)} affected people per day, {fmt(assumptions.delaySeconds)} seconds of delay and {assumptions.daysPerYear} affected days per year. Estimate confidence {fmt(assumptions.confidence * 100)}%.</p>
      <p className="small">Person-years express cumulative time across people. Biological life expectancy is a different measure.</p>
    </details>
  </div>;
}
