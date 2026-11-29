"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, MapPin, ListFilter, OctagonAlert, ScanLine } from "lucide-react";
import { category, level } from "@/lib/contracts";
import { ReportMap } from "@/components/map/report-map";
import { categoryLabel, fmt, percent } from "@/components/ui/labels";
import { SyntheticTag } from "@/components/ui/synthetic-tag";
import { useAllReports } from "@/components/ui/use-reports";
import { useTactile } from "@/components/ui/use-tactile";
import { TactileCard, tactileRunLabel } from "@/components/map/tactile-card";
import { useStreetProjects } from "@/components/ui/use-projects";
import { ProjectLayerToggle, ProjectPanel } from "@/components/projects/project-panel";
import { ReportCard } from "@/components/projects/report-card";
import { reviewFlags, type PublicProject, type ReportPoint } from "@/lib/impact/projects";
import { SeverityIcon, SeverityLegend, priorityText, severityLabel, statusLabel } from "@/components/ui/severity";
import { currentPriority, defaultPriorityConfig, highPriorityThreshold, rankByCurrentPriority, summarizeReports } from "@/lib/impact";

const noProjects: PublicProject[] = [];

export function Dashboard() {
  const [selected, setSelected] = useState<string>();
  const [categoryFilter, setCategory] = useState("");
  const [severity, setSeverity] = useState("");
  const { reports, loading, error } = useAllReports();
  const tactile = useTactile();
  const [selectedTactile, setSelectedTactile] = useState<string>();
  // A report and a tactile run share the card slot under the map: choosing one closes the other.
  const chooseReport = (id: string) => { setSelected(id); setSelectedTactile(undefined); };
  const chooseTactile = (id: string) => { setSelectedTactile(id); setSelected(undefined); };
  const tactileRun = tactile.runs.find((run) => run.id === selectedTactile);
  const [showProjects, setShowProjects] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>();
  // Street lookups use every located report in this mode, not only the filtered ones, so filtering does not refetch.
  const points = useMemo<ReportPoint[]>(() => reports.flatMap((r) => r.location ? [{ id: r.id, latitude: r.location.latitude, longitude: r.location.longitude }] : []), [reports]);
  // Always matched (cached server-side) so the report card can show procurement; the map layer stays optional.
  const projectState = useStreetProjects(points, true);
  const loaded = projectState.status === "ready" ? projectState.data.projects : noProjects;
  // Stable reference: a new empty array each render would rebuild markers and refit the map on every selection.
  const projects = useMemo(() => showProjects ? loaded : noProjects, [showProjects, loaded]);
  const flags = useMemo(() => reviewFlags(loaded, reports), [loaded, reports]);
  const filtered = useMemo(() => rankByCurrentPriority(reports.filter((r) => (!categoryFilter || r.category === categoryFilter) && (!severity || r.severity.level === severity))), [reports, categoryFilter, severity]);
  const focused = reports.find((r) => r.id === selected);
  const summary = useMemo(() => summarizeReports(reports), [reports]);
  return <main id="main" tabIndex={-1} className="shell page dashboard">
    <header className="page-head"><div><p className="eyebrow"><span /> Pedestrian accessibility</p><h1>Barrier dashboard</h1><p>Burgas · seeded demo reports and new field reports</p></div></header>
    {error && <p role="alert" className="error">{error}</p>}
    <section className="metrics" aria-label="Report totals">
      <article className="panel metric"><span className="tile-icon"><MapPin size={20} /></span><p>Open barriers</p><strong>{loading ? "—" : summary.open} <small>{loading ? "" : `of ${summary.total}`}</small></strong></article>
      <article className="panel metric"><span className="tile-icon warn"><AlertTriangle size={20} /></span><p>High priority ({highPriorityThreshold}+)</p><strong>{loading ? "—" : summary.highPriorityOpen}</strong></article>
      <article className="panel metric"><span className="tile-icon warn"><OctagonAlert size={20} /></span><p>Critical open barriers</p><strong>{loading ? "—" : summary.criticalOpen}</strong></article>
    </section>
    {!loading && summary.open > 0 && <p className="small">Open barriers only · ≈{fmt(summary.openAnnualPersonHours, 0)} person-hours lost a year (estimate)</p>}
    <div className="dash-grid">
      <section className="panel map-panel"><div className="panel-heading"><span className="tile-icon"><MapPin size={19} /></span><div><h2>Barrier map</h2><p id="map-help" className="sr-only">Select a marker, or Tab to it and press Enter, to open its details. Every marker is also listed in the priority queue.</p></div></div>
        <ReportMap reports={filtered} tactile={tactile} selectedTactile={tactileRun?.id} onSelectTactile={chooseTactile} selected={focused?.id} onSelect={chooseReport} describedBy="map-help"
          projects={projects} selectedProject={selectedProject ?? projects[0]?.id} onSelectProject={setSelectedProject} />
        <div className="map-controls"><SeverityLegend /><p className="trail-legend"><span aria-hidden="true" style={{ display: "inline-block", width: 22, height: 5, borderRadius: 3, background: "#facc15", verticalAlign: "middle", marginRight: 6 }} />Yellow line: tactile paving the AI recognised on photos, drawn along walkable OpenStreetMap paths (dotted where it could not be matched). Test output; it does not say whether the paving is intact. Click a yellow line for its photos.</p>
          {tactile.runs.length > 0 && <ul className="tactile-runs" aria-label="Tactile paving seen by the AI">{tactile.runs.map((run) => <li key={run.id}><button type="button" aria-pressed={tactileRun?.id === run.id} aria-controls="selected-tactile" onClick={() => chooseTactile(run.id)}><span aria-hidden="true" className="tactile-run-swatch" />Tactile paving · {tactileRunLabel(run, tactile.sightings)}</button></li>)}</ul>}<ProjectLayerToggle checked={showProjects} onChange={setShowProjects} count={projectState.status === "ready" ? projectState.data.projects.length : undefined} /></div>
        {focused ? <ReportCard key={focused.id} report={focused} reports={reports} state={projectState} flags={flags} onClose={() => setSelected(undefined)} />
          : tactileRun ? <TactileCard key={tactileRun.id} run={tactileRun} sightings={tactile.sightings} onClose={() => setSelectedTactile(undefined)} />
          : !loading && reports.length > 0 && <p className="map-hint">Click a marker for details.</p>}
      </section>
      <section className="panel queue"><div className="panel-heading"><span className="tile-icon"><ListFilter size={19} /></span><div><h2>Priority queue</h2><p>Accessibility {percent(defaultPriorityConfig.accessibility)} · Severity {percent(defaultPriorityConfig.severity)} · Disruption {percent(defaultPriorityConfig.time)}</p></div></div>
        <div className="filter-row"><label>Category<select value={categoryFilter} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{category.options.map((value) => <option value={value} key={value}>{categoryLabel[value]}</option>)}</select></label>
          <label>Severity<select value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">All severity levels</option>{level.options.map((value) => <option key={value} value={value}>{severityLabel[value]}</option>)}</select></label></div>
        <p className="result-count" role="status">{loading ? "" : `${filtered.length} of ${reports.length} · highest priority first`}</p>
        {loading ? <p className="empty" role="status">Loading reports…</p> : filtered.length ? <ul className="report-list">{filtered.map((r) => <li key={r.id}><button type="button" aria-pressed={focused?.id === r.id} aria-controls="selected-barrier" onClick={() => chooseReport(r.id)}><SeverityIcon level={r.severity.level} /><span><strong>{r.title}</strong><small>{severityLabel[r.severity.level]} · {categoryLabel[r.category]} · {statusLabel[r.status]}</small><SyntheticTag report={r} /></span><b title={priorityText(currentPriority(r))}><span className="sr-only">Priority </span>{currentPriority(r)}<span className="sr-only"> out of 100</span></b></button></li>)}</ul> : <p className="empty">No matches. Clear a filter.</p>}
      </section>
    </div>
    {showProjects && <ProjectPanel state={projectState} flags={flags} selected={selectedProject} onSelect={setSelectedProject} />}
    {!loading && !error && !reports.length && <section className="panel section"><p>No reports yet. Run npm run seed:demo or scan a barrier.</p><Link className="button primary" href="/scan"><ScanLine size={18} /> Report a barrier</Link></section>}
  </main>;
}
