"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ClipboardPlus, LocateFixed, MapPin } from "lucide-react";
import { category, level, reportResponse, type InfrastructureReport, type ReportInput } from "@/lib/contracts";
import { api, body } from "@/lib/contracts/client";
import { emptyAssumptions } from "@/lib/impact";
import { AssumptionsFields, readAssumptions } from "@/components/ui/assumptions-fields";
import { categoryLabel, fmt } from "@/components/ui/labels";
import { severityLabel } from "@/components/ui/severity";

/** Field report from the scan page. Saved as a live report; it appears beside the seeded demo reports. */
export function ManualReport({ sessionId, captureId, location: given, onSaved, compact = false }: {
  sessionId: string | null; captureId: string | null; location: ReportInput["location"]; onSaved?: (report: InfrastructureReport) => void;
  /** Without the section heading, for embedding in another panel. */
  compact?: boolean;
}) {
  const [fix, setFix] = useState<ReportInput["location"]>(null);
  const [gps, setGps] = useState("");
  const location = given ?? fix;
  function locate() {
    if (!window.isSecureContext || !navigator.geolocation) return setGps("GPS needs HTTPS or localhost.");
    setGps("Locating…");
    navigator.geolocation.getCurrentPosition(({ coords }) => { setFix({ latitude: coords.latitude, longitude: coords.longitude, accuracyM: coords.accuracy }); setGps(""); },
      (problem) => setGps(problem.code === 1 ? "GPS permission denied." : "No GPS fix."), { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 });
  }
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
        mode: "live", sessionId, captureId: values.get("evidence") ? captureId : null,
        location: values.get("location") ? location : null, title: values.get("title"), description: values.get("description"),
        category: values.get("category"), severity: { level: values.get("severity"), confidence: 0.5, explanation: "Physical severity estimated by the reporter." },
        assumptions: readAssumptions(values, emptyAssumptions),
      }));
      form.reset();
      setSaved(report.id);
      onSaved?.(report);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not save the report.");
    } finally {
      setBusy(false);
    }
  }

  return <section id="manual-report" className={compact ? "manual-compact" : "panel section"} aria-label={compact ? "Report a barrier" : undefined}>
    {!compact && <h2 className="inline"><ClipboardPlus size={20} /> Report a barrier</h2>}
    <form onSubmit={submit} className="edit-form no-border">
      <label>Title<input name="title" placeholder="e.g. Café tables blocking the walking line" maxLength={120} required /></label>
      <label>Description<textarea name="description" placeholder="How does it affect someone walking with a cane, a guide dog or low vision?" maxLength={1000} required /></label>
      <div className="form-grid">
        <label>Category<select name="category">{category.options.map((value) => <option key={value} value={value}>{categoryLabel[value]}</option>)}</select></label>
        <label>Physical severity<select name="severity" defaultValue="moderate">{level.options.map((value) => <option key={value} value={value}>{severityLabel[value]}</option>)}</select></label>
      </div>
      {location ? <label className="check"><input type="checkbox" name="location" defaultChecked /> Attach GPS location (±{fmt(location.accuracyM)} m)</label>
        : <p className="inline small"><MapPin size={16} /> No GPS fix: saved without a map position. <button type="button" className="link-button" onClick={locate}><LocateFixed size={14} aria-hidden="true" /> Use my location</button>{gps && ` ${gps}`}</p>}
      {captureId && <label className="check"><input type="checkbox" name="evidence" defaultChecked /> Attach latest photo</label>}
      <details className="impact-box"><summary>Impact assumptions (optional)</summary><AssumptionsFields values={emptyAssumptions} /></details>
      <button className="button primary" disabled={busy}><ClipboardPlus size={18} /> {busy ? "Saving…" : "Save report"}</button>
      {error && <p role="alert" className="error">{error}</p>}
      {saved && <p role="status">Saved. <Link href={`/reports?id=${saved}`}>Open report</Link></p>}
    </form>
  </section>;
}
