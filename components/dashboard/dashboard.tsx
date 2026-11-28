"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, MapPin, ListFilter, OctagonAlert, ScanLine } from "lucide-react";
import { category, level, type Mode } from "@/lib/contracts";
import { ReportMap } from "@/components/map/report-map";
import { categoryLabel, fmt, percent } from "@/components/ui/labels";
import { ModeSelect } from "@/components/ui/mode-select";
import { ReportDetails } from "@/components/ui/report-details";
import { SyntheticTag } from "@/components/ui/synthetic-tag";
import { useReports } from "@/components/ui/use-reports";
import { useStreetProjects } from "@/components/ui/use-projects";
import { useStreetContext } from "@/components/ui/use-street-context";
import { DataSourcesPanel, ReportStreetContext } from "@/components/projects/data-sources";
import { ProjectLayerToggle, ProjectPanel, ReportStreetProjects } from "@/components/projects/project-panel";
import { reviewFlags, type PublicProject, type ReportPoint } from "@/lib/impact/projects";
import { SeverityIcon, SeverityLegend, priorityText, severityLabel, statusLabel } from "@/components/ui/severity";
import { currentPriority, defaultPriorityConfig, highPriorityThreshold, rankByCurrentPriority, summarizeReports } from "@/lib/impact";

const noProjects: PublicProject[] = [];

export function Dashboard() {
  const [mode, setMode] = useState<Mode>("demo");
  const [selected, setSelected] = useState<string>();
  const [categoryFilter, setCategory] = useState("");
  const [severity, setSeverity] = useState("");
  const { reports, loading, error } = useReports(mode);
  const [showProjects, setShowProjects] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>();
  // Street lookups use every located report in this mode, not only the filtered ones, so filtering does not refetch.
  const points = useMemo<ReportPoint[]>(() => reports.flatMap((r) => r.location ? [{ id: r.id, latitude: r.location.latitude, longitude: r.location.longitude }] : []), [reports]);
  const projectState = useStreetProjects(points, showProjects);
  const contextState = useStreetContext(points);
  const loaded = projectState.status === "ready" ? projectState.data.projects : noProjects;
  // Stable reference: a new empty array each render would rebuild markers and refit the map on every selection.
  const projects = useMemo(() => showProjects ? loaded : noProjects, [showProjects, loaded]);
  const flags = useMemo(() => reviewFlags(loaded, reports), [loaded, reports]);
  const filtered = useMemo(() => rankByCurrentPriority(reports.filter((r) => (!categoryFilter || r.category === categoryFilter) && (!severity || r.severity.level === severity))), [reports, categoryFilter, severity]);
  const focused = filtered.find((r) => r.id === selected) ?? filtered[0];
  const summary = useMemo(() => summarizeReports(reports), [reports]);
  return <main id="main" tabIndex={-1} className="shell page">
    <header className="page-head"><div><p className="eyebrow"><span /> Pedestrian accessibility</p><h1>Barrier dashboard</h1><p>{mode === "demo" ? "Demo focus: Alexandrovska Street, Burgas · Synthetic observations around central Burgas with illustrative assumptions" : "Field observations of pedestrian barriers · Impact assumptions entered by reviewers"}</p></div><ModeSelect value={mode} onChange={setMode} /></header>
    {error && <p role="alert" className="error">{error}</p>}
    <section className="metrics" aria-label="Report totals">
      <article className="panel metric"><span className="tile-icon"><MapPin size={20} /></span><p>Open barriers</p><strong>{loading ? "—" : summary.open} <small>{loading ? "" : `of ${summary.total} reported · ${summary.resolved} resolved`}</small></strong></article>
      <article className="panel metric"><span className="tile-icon warn"><AlertTriangle size={20} /></span><p>High-priority open barriers · score {highPriorityThreshold}+</p><strong>{loading ? "—" : summary.highPriorityOpen}</strong></article>
      <article className="panel metric"><span className="tile-icon warn"><OctagonAlert size={20} /></span><p>Critical open barriers</p><strong>{loading ? "—" : summary.criticalOpen}</strong></article>
    </section>
    <p className="small">Resolved reports are excluded from these metrics.{!loading && summary.open > 0 && ` Assumption-based estimate of time lost across open barriers: about ${fmt(summary.openAnnualPersonHours, 0)} person-hours a year (not a measurement).`}</p>
    <div className="dash-grid">
      <section className="panel map-panel"><div className="panel-heading"><span className="tile-icon"><MapPin size={19} /></span><div><h2>Barrier map</h2><p id="map-help">Select a marker, or Tab to it and press Enter, to review the observation. Every marker is also listed in the priority queue.</p></div></div>
        <ReportMap reports={filtered} selected={focused?.id} onSelect={setSelected} describedBy="map-help"
          projects={projects} selectedProject={selectedProject ?? projects[0]?.id} onSelectProject={setSelectedProject} />
        <SeverityLegend />
        <div className="project-layer-control"><ProjectLayerToggle checked={showProjects} onChange={setShowProjects} count={projectState.status === "ready" ? projectState.data.projects.length : undefined} /></div>
      </section>
      <section className="panel queue"><div className="panel-heading"><span className="tile-icon"><ListFilter size={19} /></span><div><h2>Priority queue</h2><p>Ranked by accessibility impact ({percent(defaultPriorityConfig.accessibility)}), physical severity ({percent(defaultPriorityConfig.severity)}) and disruption ({percent(defaultPriorityConfig.time)})</p></div></div>
        <div className="filter-row"><label>Category<select value={categoryFilter} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{category.options.map((value) => <option value={value} key={value}>{categoryLabel[value]}</option>)}</select></label>
          <label>Severity<select value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">All severity levels</option>{level.options.map((value) => <option key={value} value={value}>{severityLabel[value]}</option>)}</select></label></div>
        <p className="result-count" role="status">{loading ? "" : `Showing ${filtered.length} of ${reports.length} barriers, highest priority first`}</p>
        {loading ? <p className="empty" role="status">Loading reports…</p> : filtered.length ? <ul className="report-list">{filtered.map((r) => <li key={r.id}><button type="button" aria-pressed={focused?.id === r.id} aria-controls="selected-barrier" onClick={() => setSelected(r.id)}><SeverityIcon level={r.severity.level} /><span><strong>{r.title}</strong><small>{severityLabel[r.severity.level]} severity · {categoryLabel[r.category]} · {statusLabel[r.status]}</small><SyntheticTag report={r} /></span><b title={priorityText(currentPriority(r))}><span className="sr-only">Priority </span>{currentPriority(r)}<span className="sr-only"> out of 100</span></b></button></li>)}</ul> : <p className="empty">No barriers match these filters. Choose &ldquo;All categories&rdquo; or &ldquo;All severity levels&rdquo; to widen the list.</p>}
      </section>
    </div>
    {showProjects && <ProjectPanel state={projectState} flags={flags} selected={selectedProject} onSelect={setSelectedProject} />}
    {focused && <section id="selected-barrier" className="panel section" aria-label="Selected barrier details"><ReportDetails report={focused} />{focused.location && <ReportStreetContext state={contextState} reportId={focused.id} />}{focused.location && <ReportStreetProjects state={projectState} reportId={focused.id} flags={flags} onEnable={() => setShowProjects(true)} />}<Link className="button secondary" href={`/reports?mode=${mode}&id=${focused.id}`}>Review report</Link></section>}
    {!loading && !!reports.length && <DataSourcesPanel projects={projectState} context={contextState} located={points.length} total={reports.length} />}
    {!loading && !error && !reports.length && <section className="panel section"><p>{mode === "demo" ? "No demo reports yet. Run npm run seed:demo to load the synthetic Burgas reports, or start a demo scan." : "No live barrier reports yet. Start a street scan or report a barrier you can see."}</p><Link className="button primary" href={`/scan?mode=${mode}`}><ScanLine size={18} /> Report a barrier</Link></section>}
  </main>;
}
