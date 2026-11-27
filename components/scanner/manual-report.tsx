"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ClipboardPlus, MapPin } from "lucide-react";
import { category, level, reportResponse, type Mode, type ReportInput } from "@/lib/contracts";
import { api, body } from "@/lib/contracts/client";
import { demoAssumptions, emptyAssumptions } from "@/lib/impact";
import { AssumptionsFields, readAssumptions } from "@/components/ui/assumptions-fields";
import { categoryLabel, fmt } from "@/components/ui/labels";
import { severityLabel } from "@/components/ui/severity";

export function ManualReport({ mode, sessionId, captureId, location }: { mode: Mode; sessionId: string | null; captureId: string | null; location: ReportInput["location"] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const { report } = await api("/api/reports", reportResponse, body({
        mode, sessionId, captureId: values.get("evidence") ? captureId : null,
        location: values.get("location") ? location : null, title: values.get("title"), description: values.get("description"),
        category: values.get("category"), severity: { level: values.get("severity"), confidence: 0.5, explanation: "Physical severity estimated by the reporter." },
        assumptions: readAssumptions(values),
      }));
      form.reset();
      setSaved(report.id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not save the report.");
    } finally {
      setBusy(false);
    }
  }

  return <section id="manual-report" className="panel section">
    <h2 className="inline"><ClipboardPlus size={20} /> Report a barrier</h2>
    <p>{mode === "demo" ? "Demo reports and their sample assumptions stay in the demo workspace." : "Describe the barrier as a pedestrian meets it. Enter footfall and delay assumptions only when you have a basis for them."}</p>
    <form onSubmit={submit} className="edit-form no-border">
      <label>Title<input name="title" placeholder="e.g. Café tables blocking the walking line" maxLength={120} required /></label>
      <label>Description<textarea name="description" placeholder="Where is it, and how does it affect someone walking with a cane, a guide dog or low vision?" maxLength={1000} required /></label>
      <div className="form-grid">
        <label>Category<select name="category">{category.options.map((value) => <option key={value} value={value}>{categoryLabel[value]}</option>)}</select></label>
        <label>Physical severity<select name="severity" defaultValue="moderate">{level.options.map((value) => <option key={value} value={value}>{severityLabel[value]}</option>)}</select></label>
      </div>
      <p className="small">Use Accessibility obstacle for blocked walking lines, head-height hazards, missing tactile paving and blocked curb ramps.</p>
      {location ? <label className="check"><input type="checkbox" name="location" defaultChecked /> Attach {mode === "demo" ? "demo" : "GPS"} location (±{fmt(location.accuracyM)} m)</label>
        : <p className="inline small"><MapPin size={16} /> Location unresolved. You can still file this report.</p>}
      {captureId && <label className="check"><input type="checkbox" name="evidence" /> Attach latest scan image and its available location evidence</label>}
      <h3>Impact assumptions</h3>
      <AssumptionsFields values={mode === "demo" ? demoAssumptions : emptyAssumptions} />
      <button className="button primary" disabled={busy}><ClipboardPlus size={18} /> {busy ? "Saving…" : "Save report"}</button>
      {error && <p role="alert" className="error">{error}</p>}
      {saved && <p role="status">Report saved. <Link href={`/reports?mode=${mode}&id=${saved}`}>Open report</Link></p>}
    </form>
  </section>;
}
