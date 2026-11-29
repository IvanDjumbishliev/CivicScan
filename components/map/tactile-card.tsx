"use client";

import { MapPin, X } from "lucide-react";
import type { TactileRun, TactileSighting } from "@/lib/analysis/tactile";
import { OutlinedPhoto } from "@/components/scanner/tactile-photo";

const clock = (iso: string, timeZone?: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone });
const day = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone });
const pct = (value: number) => `${Math.round(value * 100)}%`;
const range = (values: number[], format: (value: number) => string) => {
  const low = Math.min(...values), high = Math.max(...values);
  return low === high ? format(low) : `${format(low)}–${format(high)}`;
};

/** The run's sightings in time order (photos missing from the list are skipped). */
export function runSightings(run: TactileRun, sightings: readonly TactileSighting[]) {
  const byId = new Map(sightings.map((item) => [item.captureId, item]));
  return run.captureIds.flatMap((id) => byId.get(id) ?? []).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

/** Short label for the run list under the map, e.g. "5 photos · 11:11:46–11:12:01". */
export function tactileRunLabel(run: TactileRun, sightings: readonly TactileSighting[], timeZone?: string) {
  const shots = runSightings(run, sightings);
  const count = `${run.captureIds.length} photo${run.captureIds.length === 1 ? "" : "s"}`;
  if (!shots.length) return count;
  const first = clock(shots[0].capturedAt, timeZone), last = clock(shots[shots.length - 1].capturedAt, timeZone);
  return `${count} · ${first === last ? first : `${first}–${last}`}`;
}

/** Details for one yellow run, shown under the map like a report card: when, how sure, how precise, and every photo with its red outline. */
export function TactileCard({ run, sightings, onClose, timeZone }: { run: TactileRun; sightings: readonly TactileSighting[]; onClose: () => void; timeZone?: string }) {
  const shots = runSightings(run, sightings);
  const accuracy = shots.flatMap((item) => item.accuracyM ?? []);
  const [latitude, longitude] = run.points[0];
  const shape = run.points.length === 1 ? "Single sighting" : run.snapped ? "Drawn along the walkable path" : "Straight between GPS fixes";
  return <section id="selected-tactile" className="report-card tactile-card" aria-label="Selected tactile paving">
    <div className="card-head">
      <div><h3>Tactile paving (AI)</h3><p className="card-meta"><MapPin size={14} aria-hidden="true" /> {latitude.toFixed(5)}, {longitude.toFixed(5)} · {tactileRunLabel(run, sightings, timeZone)}</p></div>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Close details"><X size={18} aria-hidden="true" /></button>
    </div>
    <div className="tag-row"><span className="pill">AI test output</span><span className="pill">{shape}</span></div>
    {shots.length > 0 && <dl className="details-grid tactile-facts">
      <div><dt>Seen</dt><dd>{day(shots[0].capturedAt, timeZone)}, {clock(shots[0].capturedAt, timeZone)}{shots.length > 1 ? `–${clock(shots[shots.length - 1].capturedAt, timeZone)}` : ""}</dd></div>
      <div><dt>AI confidence</dt><dd>{range(shots.map((item) => item.confidence), pct)}</dd></div>
      <div><dt>GPS accuracy</dt><dd>{accuracy.length ? `±${range(accuracy, (value) => `${Math.round(value)}`)} m` : "No GPS fix"}</dd></div>
      <div><dt>Scan</dt><dd>{shots[0].sessionId.slice(0, 8)}</dd></div>
    </dl>}
    <p className="small">Shows where the AI recognised tactile paving on the photos (outlined in red). It does not say whether the paving is intact or broken, so report damage manually. Positions are the phone&apos;s GPS when each photo was taken.</p>
    <ul className="tactile-photos">
      {shots.map((item) => <li key={item.captureId}><figure>
        <OutlinedPhoto className="tactile-shot" captureId={item.captureId} regions={item.regions} alt={`Photo at ${clock(item.capturedAt, timeZone)}, tactile paving outlined in red`} />
        <figcaption>{clock(item.capturedAt, timeZone)} · {pct(item.confidence)}{item.accuracyM !== null ? ` · ±${Math.round(item.accuracyM)} m` : ""}</figcaption>
      </figure></li>)}
    </ul>
  </section>;
}
