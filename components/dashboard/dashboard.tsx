"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Clock3, MapPin, ListFilter, ScanLine } from "lucide-react";
import { category, level, type Mode } from "@/lib/contracts";
import { ReportMap } from "@/components/map/report-map";
import { categoryLabel, fmt } from "@/components/ui/labels";
import { ModeSelect } from "@/components/ui/mode-select";
import { ReportDetails } from "@/components/ui/report-details";
import { useReports } from "@/components/ui/use-reports";
import { highPriorityThreshold, summarizeReports } from "@/lib/impact";

export function Dashboard() {
  const [mode, setMode] = useState<Mode>("demo");
  const [selected, setSelected] = useState<string>();
  const [categoryFilter, setCategory] = useState("");
  const [severity, setSeverity] = useState("");
  const { reports, loading, error } = useReports(mode);
  const filtered = useMemo(() => reports.filter((r) => (!categoryFilter || r.category === categoryFilter) && (!severity || r.severity.level === severity)).sort((a, b) => b.impact.priority - a.impact.priority), [reports, categoryFilter, severity]);
  const focused = filtered.find((r) => r.id === selected) ?? filtered[0];
  const summary = useMemo(() => summarizeReports(reports), [reports]);
  return <main className="shell page">
    <header className="page-head"><div><p className="eyebrow"><span /> Pedestrian accessibility</p><h1>Barrier dashboard</h1><p>{mode === "demo" ? "Demo focus: Alexandrovska Street, Burgas · Synthetic observations around central Burgas with illustrative assumptions" : "Field observations of pedestrian barriers · Impact assumptions entered by reviewers"}</p></div><ModeSelect value={mode} onChange={setMode} /></header>
    {error && <p role="alert" className="error">{error}</p>}
    <section className="metrics" aria-label="Report totals">
      <article className="panel metric"><span className="tile-icon"><MapPin size={20} /></span><p>Open barriers</p><strong>{loading ? "—" : summary.open} <small>{loading ? "" : `of ${summary.total} reported · ${summary.resolved} resolved`}</small></strong></article>
      <article className="panel metric"><span className="tile-icon warn"><AlertTriangle size={20} /></span><p>High-priority open barriers · score {highPriorityThreshold}+</p><strong>{loading ? "—" : summary.highPriorityOpen}</strong></article>
      <article className="panel metric"><span className="tile-icon"><Clock3 size={20} /></span><p>Estimated annual pedestrian time lost · open barriers</p><strong>{loading ? "—" : fmt(summary.openAnnualPersonHours)} <small>person-hours</small></strong></article>
    </section>
    <p className="small">Resolved reports are excluded from these metrics. Time lost is an estimate based on each report&apos;s stated assumptions, not a measurement.</p>
    <div className="dash-grid">
      <section className="panel map-panel"><div className="panel-heading"><span className="tile-icon"><MapPin size={19} /></span><div><h2>Barrier map</h2><p>Select a marker to review the observation. Every marker is also listed in the priority queue.</p></div></div>
        <ReportMap reports={filtered} selected={focused?.id} onSelect={setSelected} />
        <div className="legend">{level.options.map((value) => <span key={value}><i className={`dot ${value}`} />{value}</span>)}</div>
      </section>
      <section className="panel queue"><div className="panel-heading"><span className="tile-icon"><ListFilter size={19} /></span><div><h2>Priority queue</h2><p>Ranked by physical severity, estimated delay and accessibility impact</p></div></div>
        <div className="filter-row"><label>Category<select value={categoryFilter} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{category.options.map((value) => <option value={value} key={value}>{categoryLabel[value]}</option>)}</select></label>
          <label>Severity<select value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">All severity levels</option>{level.options.map((value) => <option key={value}>{value}</option>)}</select></label></div>
        {loading ? <p className="empty" role="status">Loading reports…</p> : filtered.length ? <ul className="report-list">{filtered.map((r) => <li key={r.id}><button aria-pressed={focused?.id === r.id} onClick={() => setSelected(r.id)}><i className={`dot ${r.severity.level}`} /><span><strong>{r.title}</strong><small>{categoryLabel[r.category]} · {r.status}</small></span><b>{r.impact.priority}</b></button></li>)}</ul> : <p className="empty">No barriers match these filters.</p>}
      </section>
    </div>
    {focused && <section className="panel section"><ReportDetails report={focused} /><Link className="button secondary" href={`/reports?mode=${mode}&id=${focused.id}`}>Review report</Link></section>}
    {!loading && !error && !reports.length && <section className="panel section"><p>{mode === "demo" ? "No demo reports yet. Run npm run seed:demo to load the synthetic Burgas reports, or start a demo scan." : "No live barrier reports yet. Start a street scan or report a barrier you can see."}</p><Link className="button primary" href={`/scan?mode=${mode}`}><ScanLine size={18} /> Report a barrier</Link></section>}
  </main>;
}
