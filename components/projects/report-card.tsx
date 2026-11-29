import Link from "next/link";
import { CircleCheck, ExternalLink, Landmark, MapPin, X } from "lucide-react";
import type { InfrastructureReport } from "@/lib/contracts";
import { currentPriority } from "@/lib/impact";
import { notDoneSignal, projectKindLabel, type NotDoneSignal, type PublicProject, type ReviewFlag } from "@/lib/impact/projects";
import type { ProjectsState } from "@/components/ui/use-projects";
import { categoryLabel, fmt, sourceLabel } from "@/components/ui/labels";
import { SeverityBadge, priorityText, statusLabel } from "@/components/ui/severity";
import { SyntheticTag, isSynthetic } from "@/components/ui/synthetic-tag";
import { isSyntheticProject, shortTitle } from "./project-panel";

const budget = (project: PublicProject) => project.valueEur === null ? null : `€${fmt(project.valueEur, 0)}`;

/** Matched procurement: top record's name and budget, or a clean fallback. */
function Procurement({ state, projects, publicDemo }: { state: ProjectsState; projects: PublicProject[] | null; publicDemo: boolean }) {
  if (state.status === "indexing") return <p className="small">Reading ЦАИС ЕОП open data… {state.total ? Math.round(state.done / state.total * 100) : 0}%</p>;
  if (state.status === "error") return <p className="small">Procurement data unavailable right now.</p>;
  if (!projects) return <p className="small">{publicDemo ? "Checking demo projects…" : "Checking ЦАИС ЕОП…"}</p>;
  if (!projects.length) return <p className="small">{publicDemo ? "No synthetic project matches this report." : "No ЦАИС ЕОП record names this street."}</p>;
  const [top] = projects;
  const value = budget(top);
  return <div className="card-project">
    <p className="card-budget">{value ?? "Budget not published"}{value && <small> {top.kind === "contract" ? "contract" : "estimate"}</small>}</p>
    {isSyntheticProject(top) ? <p>{shortTitle(top.title, 90)}</p> : <a href={top.sourceUrl ?? top.dataUrl} target="_blank" rel="noopener noreferrer">{shortTitle(top.title, 90)} <ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>}
    <small>{projectKindLabel[top.kind]} {top.publishedOn}{projects.length > 1 ? ` · +${projects.length - 1} more` : ""}</small>
  </div>;
}

/** Matched procurement on the report's street plus the NOT DONE / RESOLVED indicator. */
export function StreetSignal({ report, signal, state, publicDemo = false }: { report: Pick<InfrastructureReport, "status">; signal: NotDoneSignal | null; state: ProjectsState; publicDemo?: boolean }) {
  return <>
    <div className="card-section"><h4 className="inline"><Landmark size={15} aria-hidden="true" /> {publicDemo ? "Synthetic procurement example" : "Public procurement on this street"}</h4><Procurement state={state} projects={signal?.projects ?? null} publicDemo={publicDemo} /></div>
    {report.status === "resolved" ? <p className="status-flag done"><CircleCheck size={16} aria-hidden="true" /> RESOLVED</p>
      : <div className={`status-flag${signal?.red ? " red" : ""}`} role="note">
        <strong>NOT DONE</strong>
        <small>{signal?.red
          ? `${publicDemo ? "Illustrative contract" : "Public money on record"} + ${signal.nearbyOpen} open reports on this street. Street-level signal to verify on site, not a legal or completion verdict.`
          : signal ? `${signal.nearbyOpen} open report${signal.nearbyOpen === 1 ? "" : "s"} here${signal.projects.length ? "" : ", no matched procurement"}.` : "Open barrier report."}</small>
      </div>}
  </>;
}

/**
 * Compact card for the report selected on the map or in the queue: barrier facts, the matched public
 * procurement on its street, and a NOT DONE indicator.
 */
export function ReportCard({ report, reports, state, flags, onClose, publicDemo = false }: {
  report: InfrastructureReport; reports: readonly InfrastructureReport[]; state: ProjectsState;
  flags?: ReadonlyMap<string, ReviewFlag>; onClose: () => void; publicDemo?: boolean;
}) {
  const signal = state.status === "ready" ? notDoneSignal(report, reports, state.data, flags) : null;
  const where = signal?.street ? `ул. „${signal.street}“` : report.location ? `${report.location.latitude.toFixed(4)}, ${report.location.longitude.toFixed(4)}` : "Location unresolved";
  const priority = currentPriority(report);
  return <section id="selected-barrier" className="report-card" aria-label={`Selected barrier: ${report.title}`}>
    <div className="card-head">
      <div><h3>{report.title}</h3><p className="card-meta"><MapPin size={14} aria-hidden="true" /> {where} · {categoryLabel[report.category]}</p></div>
      <b className="card-score" title={priorityText(priority)}><span className="sr-only">Priority </span>{priority}<span className="sr-only"> out of 100</span></b>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close details"><X size={18} aria-hidden="true" /></button>
    </div>
    <div className="tag-row"><SeverityBadge level={report.severity.level} /><span className="pill">{statusLabel[report.status]}</span><SyntheticTag report={report} /></div>
    <p className="small">{isSynthetic(report) ? "Synthetic demo data." : `${sourceLabel[report.source]}.`} Verify on site before acting.</p>
    <StreetSignal report={report} signal={signal} state={state} publicDemo={publicDemo} />
    <Link className="card-link" href={`/reports?id=${report.id}`}>Full report →</Link>
  </section>;
}
