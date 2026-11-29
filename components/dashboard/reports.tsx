"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardList, Pencil, Plus, Save, X } from "lucide-react";
import { category, level, reportResponse, status, type InfrastructureReport } from "@/lib/contracts";
import { api, body } from "@/lib/contracts/client";
import { AssumptionsFields, readAssumptions } from "@/components/ui/assumptions-fields";
import { categoryLabel } from "@/components/ui/labels";
import { ManualReport } from "@/components/scanner/manual-report";
import { StreetSignal } from "@/components/projects/report-card";
import { ReportDetails } from "@/components/ui/report-details";
import { SeverityIcon, priorityText, severityLabel, statusLabel } from "@/components/ui/severity";
import { SyntheticTag } from "@/components/ui/synthetic-tag";
import { useAllReports } from "@/components/ui/use-reports";
import { useStreetProjects } from "@/components/ui/use-projects";
import { notDoneSignal, reviewFlags, type ReportPoint } from "@/lib/impact/projects";
import { currentPriority, rankByCurrentPriority } from "@/lib/impact";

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
  return <form onSubmit={save} className="edit-form no-border">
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

/** One-click review status, saved immediately. */
function StatusButtons({ report, onSave }: { report: InfrastructureReport; onSave: (report: InfrastructureReport) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function set(next: InfrastructureReport["status"]) {
    setBusy(true);
    setError("");
    try {
      onSave((await api(`/api/reports/${report.id}`, reportResponse, body({ status: next }, "PATCH"))).report);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not update the status.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="status-row">
    <div className="switch" role="group" aria-label="Review status">{status.options.map((item) => <button key={item} type="button" disabled={busy} aria-pressed={report.status === item} onClick={() => report.status !== item && void set(item)}>{statusLabel[item]}</button>)}</div>
    {error && <p role="alert" className="error">{error}</p>}
  </div>;
}

export function Reports({ publicDemo = false, cloudOperator = false }: { publicDemo?: boolean; cloudOperator?: boolean } = {}) {
  const params = useSearchParams();
  const [selected, setSelected] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const { reports, setReports, loading, error, reload } = useAllReports(publicDemo);
  const ranked = useMemo(() => rankByCurrentPriority(reports), [reports]);
  const query = search.toLowerCase().trim();
  const filtered = ranked.filter((r) => `${r.title} ${r.description} ${categoryLabel[r.category]} ${r.severity.level} ${r.status}`.toLowerCase().includes(query));
  const current = filtered.find((r) => r.id === selected) ?? filtered[0];
  // Every located report is looked up so the NOT DONE signal can count open barriers on the same street.
  const points = useMemo<ReportPoint[]>(() => reports.flatMap((r) => r.location && (!cloudOperator || r.mode === "demo") ? [{ id: r.id, latitude: r.location.latitude, longitude: r.location.longitude }] : []), [reports, cloudOperator]);
  const projectState = useStreetProjects(points, true);
  const flags = useMemo(() => reviewFlags(projectState.status === "ready" ? projectState.data.projects : [], reports), [projectState, reports]);
  const signal = current && projectState.status === "ready" ? notDoneSignal(current, reports, projectState.data, flags) : null;
  const canEdit = !publicDemo && (!cloudOperator || current?.mode === "live");
  const open = reports.filter((r) => r.status !== "resolved").length;
  const update = (updated: InfrastructureReport) => setReports((old) => old.map((item) => item.id === updated.id ? updated : item));
  return <main id="main" tabIndex={-1} className="shell page reports-page">
    <header className="page-head"><div><p className="eyebrow"><span /> Review</p><h1>Barrier reports</h1><p>{loading ? "Loading…" : `${reports.length} reports · ${open} open`}</p></div>
      {!publicDemo && <button type="button" className="button primary" aria-expanded={adding} aria-controls="manual-report" onClick={() => setAdding((value) => !value)}>{adding ? <><X size={18} /> Close</> : <><Plus size={18} /> Add report</>}</button>}</header>
    {!publicDemo && adding && <section className="panel section add-panel"><ManualReport compact sessionId={null} captureId={null} location={null} onSaved={(report) => { reload(); setSelected(report.id); setAdding(false); setSearch(""); }} /></section>}
    <div className="dash-grid reports-grid">
      <section className="panel queue"><div className="panel-heading"><span className="tile-icon"><ClipboardList size={19} /></span><div><h2>Reports</h2><p>Highest priority first</p></div></div>
        <div className="filter-row"><label><span className="sr-only">Search reports</span><input type="search" aria-controls="report-results" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, category or severity" /></label></div>
        {query && <p className="result-count" role="status">{filtered.length} of {reports.length} match</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {loading ? <p className="empty" role="status">Loading reports…</p> : filtered.length ? <ul id="report-results" className="report-list">{filtered.map((r) => <li key={r.id}><button type="button" onClick={() => setSelected(r.id)} aria-pressed={current?.id === r.id} aria-controls="selected-report"><SeverityIcon level={r.severity.level} /><span><strong>{r.title}</strong><small>{severityLabel[r.severity.level]} · {categoryLabel[r.category]} · {statusLabel[r.status]}</small><SyntheticTag report={r} /></span><b title={priorityText(currentPriority(r))}><span className="sr-only">Priority </span>{currentPriority(r)}<span className="sr-only"> out of 100</span></b></button></li>)}</ul> : <p id="report-results" className="empty">No matches. Clear the search.</p>}
      </section>
      {current && <section id="selected-report" className="panel section" aria-label="Selected report details">
        <ReportDetails report={current} street={signal?.street} />
        {canEdit && <StatusButtons report={current} onSave={update} />}
        {current.location && (!cloudOperator || current.mode === "demo") && <StreetSignal report={current} signal={signal} state={projectState} publicDemo={publicDemo || cloudOperator} />}
        {canEdit && <details className="edit-box"><summary className="inline"><Pencil size={16} aria-hidden="true" /> Edit report</summary><Editor key={current.id} report={current} onSave={update} /></details>}
      </section>}
    </div>
  </main>;
}
