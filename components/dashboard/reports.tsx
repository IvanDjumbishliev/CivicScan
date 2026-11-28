"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ClipboardList, Plus, Save } from "lucide-react";
import { category, level, reportResponse, status, type InfrastructureReport, type Mode } from "@/lib/contracts";
import { api, body } from "@/lib/contracts/client";
import { AssumptionsFields, readAssumptions } from "@/components/ui/assumptions-fields";
import { categoryLabel } from "@/components/ui/labels";
import { ModeSelect } from "@/components/ui/mode-select";
import { ReportDetails } from "@/components/ui/report-details";
import { SeverityIcon, severityLabel, statusLabel } from "@/components/ui/severity";
import { SyntheticTag } from "@/components/ui/synthetic-tag";
import { useReports } from "@/components/ui/use-reports";
import { useStreetProjects } from "@/components/ui/use-projects";
import { ReportStreetProjects } from "@/components/projects/project-panel";
import { reviewFlags, type ReportPoint } from "@/lib/impact/projects";

function Editor({ report, onSave }: { report: InfrastructureReport; onSave: (report: InfrastructureReport) => void }) {
  const [state, setState] = useState({ busy: false, message: "", error: false });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setState({ busy: true, message: "", error: false });
    try {
      const { report: updated } = await api(`/api/reports/${report.id}`, reportResponse, body({
        title: values.get("title"), description: values.get("description"), category: values.get("category"),
        status: values.get("status"), severity: { level: values.get("level"), explanation: values.get("explanation"), confidence: Number(values.get("severityConfidence")) },
        assumptions: readAssumptions(values),
      }, "PATCH"));
      onSave(updated);
      setState({ busy: false, message: "Report saved.", error: false });
    } catch (error) {
      setState({ busy: false, message: error instanceof Error ? error.message : "Could not save changes.", error: true });
    }
  }
  return <form onSubmit={save} className="edit-form">
    <h3>Review and edit</h3>
    <label>Title<input name="title" defaultValue={report.title} maxLength={120} required /></label>
    <label>Description<textarea name="description" defaultValue={report.description} maxLength={1000} required /></label>
    <div className="form-grid">
      <label>Category<select name="category" defaultValue={report.category}>{category.options.map((item) => <option key={item} value={item}>{categoryLabel[item]}</option>)}</select></label>
      <label>Review status<select name="status" defaultValue={report.status}>{status.options.map((item) => <option key={item} value={item}>{statusLabel[item]}</option>)}</select></label>
      <label>Physical severity<select name="level" defaultValue={report.severity.level}>{level.options.map((item) => <option key={item} value={item}>{severityLabel[item]}</option>)}</select></label>
      <label>Severity confidence (0–1)<input name="severityConfidence" type="number" min={0} max={1} step="any" defaultValue={report.severity.confidence} required /></label>
    </div>
    <label>Severity reasoning<textarea name="explanation" defaultValue={report.severity.explanation} maxLength={1000} required /></label>
    <h3>Impact assumptions</h3>
    <AssumptionsFields values={report.assumptions} />
    <button className="button primary" disabled={state.busy}><Save size={17} /> {state.busy ? "Saving…" : "Save changes"}</button>
    {state.message && <p role={state.error ? "alert" : "status"} className={state.error ? "error" : ""}>{state.message}</p>}
  </form>;
}

export function Reports() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("mode") === "live" ? "live" : "demo");
  const [selected, setSelected] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  const { reports, setReports, loading, error } = useReports(mode);
  const filtered = reports.filter((r) => `${r.title} ${r.description} ${categoryLabel[r.category]} ${r.severity.level} ${r.status}`.toLowerCase().includes(search.toLowerCase().trim()));
  const current = filtered.find((r) => r.id === selected) ?? filtered[0];
  const [lookup, setLookup] = useState(false);
  // Every located report is looked up so the review flag can count open barriers on the same street.
  const points = useMemo<ReportPoint[]>(() => reports.flatMap((r) => r.location ? [{ id: r.id, latitude: r.location.latitude, longitude: r.location.longitude }] : []), [reports]);
  const projectState = useStreetProjects(points, lookup);
  const flags = useMemo(() => reviewFlags(projectState.status === "ready" ? projectState.data.projects : [], reports), [projectState, reports]);
  return <main id="main" tabIndex={-1} className="shell page">
    <header className="page-head"><div><h1>Barrier reports</h1><p>Review evidence, update assumptions, and track each barrier until it is resolved.</p></div><ModeSelect value={mode} onChange={setMode} /></header>
    <div className="dash-grid reports-grid">
      <section className="panel queue"><div className="panel-heading"><span className="tile-icon"><ClipboardList size={19} /></span><div><h2>Observations</h2><p>{mode === "demo" ? "Demo workspace · synthetic data" : "Live workspace"}</p></div></div>
        <div className="filter-row"><label>Search reports<input type="search" aria-controls="report-results" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by title, category, or severity" /></label></div>
        <p className="result-count" role="status">{loading ? "" : search.trim() ? `${filtered.length} of ${reports.length} reports match “${search.trim()}”` : `${reports.length} reports`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {loading ? <p className="empty" role="status">Loading reports…</p> : filtered.length ? <ul id="report-results" className="report-list">{filtered.map((r) => <li key={r.id}><button type="button" onClick={() => setSelected(r.id)} aria-pressed={current?.id === r.id} aria-controls="selected-report"><SeverityIcon level={r.severity.level} /><span><strong>{r.title}</strong><small>{severityLabel[r.severity.level]} severity · {categoryLabel[r.category]} · {statusLabel[r.status]}</small><SyntheticTag report={r} /></span></button></li>)}</ul> : <p id="report-results" className="empty">No matching barrier reports. Clear the search to see all reports.</p>}
        <div className="queue-action"><Link className="button secondary" href={`/scan?mode=${mode}#manual-report`}><Plus size={18} /> Report a barrier</Link></div>
      </section>
      {current && <section id="selected-report" className="panel section" aria-label="Selected report details"><ReportDetails report={current} />{current.location && <ReportStreetProjects state={projectState} reportId={current.id} flags={flags} onEnable={() => setLookup(true)} />}<Editor key={current.id} report={current} onSave={(updated) => setReports((old) => old.map((item) => item.id === updated.id ? updated : item))} /></section>}
    </div>
  </main>;
}
