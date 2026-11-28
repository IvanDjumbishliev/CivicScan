"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { Camera, ImageUp, Cpu, ListOrdered, LocateFixed, Play, Square, Volume2 } from "lucide-react";
import { analyzeResponse, locationResponse, sessionDetail, sessionResponse, type AnalysisResult, type LocationSample, type ScanSession, type SessionDetail } from "@/lib/contracts";
import { api, body, uploadJpeg } from "@/lib/contracts/client";
import { analyzePixels, heuristicLabel } from "@/lib/analysis/heuristic";
import { currentPriority, rankByCurrentPriority } from "@/lib/impact";
import { categoryLabel, fmt } from "@/components/ui/labels";
import { SeverityIcon, priorityText, severityLabel } from "@/components/ui/severity";
import { SyntheticTag } from "@/components/ui/synthetic-tag";
import { useAllReports } from "@/components/ui/use-reports";
import { ManualReport } from "./manual-report";
import { beep, unlockBeeper } from "./beeper";

const activeScanKey = "civicscan.activeScan";

function rememberScan(id: string | null) {
  try {
    if (id) sessionStorage.setItem(activeScanKey, id);
    else sessionStorage.removeItem(activeScanKey);
  } catch {
    // The scan can still run when browser storage is disabled.
  }
}

function locationFrom(position: GeolocationPosition, sessionId: string): LocationSample {
  const { latitude, longitude, accuracy } = position.coords;
  return { sessionId, latitude, longitude, accuracyM: accuracy, timestamp: new Date(position.timestamp).toISOString() };
}

const gpsReady = () => typeof window !== "undefined" && window.isSecureContext && !!navigator.geolocation;

/** A fresh fix taken now, so a photo uploaded right after it can be matched to a position. */
function freshFix(sessionId: string) {
  return new Promise<LocationSample | null>((resolve) => {
    if (!gpsReady()) return resolve(null);
    navigator.geolocation.getCurrentPosition((position) => resolve(locationFrom(position, sessionId)), () => resolve(null), { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
  });
}

async function jpeg(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing is unavailable.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Same heuristic the server runs, on the local canvas, for an instant cue before upload.
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const local = analyzePixels({ data: pixels.data, width: pixels.width, height: pixels.height, channels: 4 });
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("JPEG conversion failed.")), "image/jpeg", 0.78));
    return { blob, local };
  } finally {
    image.close();
  }
}

/**
 * One scan page: phone camera + GPS (and an optional ESP32-CAM), with every report, seeded demo and new
 * field reports, in a single list. New reports are saved as field (live) reports; seeded ones keep
 * their "Synthetic demo" label.
 */
export function Scanner() {
  const [deviceId, setDeviceId] = useState("");
  const [cameraConsent, setCameraConsent] = useState(false);
  const [scan, setScan] = useState<ScanSession | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [error, setError] = useState("");
  const [analysisMessage, setAnalysisMessage] = useState("");
  const [analysisReport, setAnalysisReport] = useState("");
  const [localCheck, setLocalCheck] = useState<AnalysisResult | null>(null);
  const [sound, setSound] = useState(true);
  const [location, setLocation] = useState<LocationSample | null>(null);
  const [gps, setGps] = useState("");
  const { reports, loading, reload } = useAllReports();
  const soundRef = useRef(true);
  const watch = useRef<number | null>(null);
  const sessionRef = useRef<ScanSession | null>(null);
  const stopping = useRef(false);
  const activeId = scan && !scan.stoppedAt ? scan.id : null;

  useEffect(() => {
    const controller = new AbortController();
    async function restore() {
      try {
        const id = sessionStorage.getItem(activeScanKey);
        if (!id) return;
        const state = await api(`/api/sessions/${id}`, sessionDetail, { signal: controller.signal });
        if (controller.signal.aborted) return;
        // Older demo-mode sessions are not resumed: the scan page now records field reports only.
        if (state.session.stoppedAt || state.session.mode !== "live") {
          rememberScan(null);
          return;
        }
        sessionRef.current = state.session;
        setDeviceId(state.session.deviceId ?? "");
        setCameraConsent(state.session.cameraAllowed);
        setDetail(state);
        setScan(state.session);
      } catch {
        // A stale or missing session just means starting fresh.
        rememberScan(null);
      } finally {
        if (!controller.signal.aborted) setRestoring(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, []);

  useEffect(() => () => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
  }, []);

  // Session detail (device heartbeat, sensor stream, device photos) while a scan runs.
  useEffect(() => {
    if (!scan?.id || scan.stoppedAt) return;
    const id = scan.id;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function loop() {
      try {
        if (stopping.current) return;
        const state = await api(`/api/sessions/${id}`, sessionDetail, { signal: controller.signal });
        if (controller.signal.aborted || stopping.current) return;
        setDetail(state);
        if (state.session.stoppedAt) {
          rememberScan(null);
          sessionRef.current = state.session;
          setScan(state.session);
          if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
          watch.current = null;
        }
      } catch (problem) {
        if (!controller.signal.aborted && !stopping.current && problem instanceof Error) setError(problem.message);
      } finally {
        if (!controller.signal.aborted && !sessionRef.current?.stoppedAt) timer = setTimeout(loop, 2000);
      }
    }
    void loop();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [scan?.id, scan?.stoppedAt]);

  function stopTracking() {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
  }

  function showFix(sample: LocationSample) {
    setLocation(sample);
    setGps(`±${fmt(sample.accuracyM)} m`);
  }

  function postFix(sample: LocationSample) {
    showFix(sample);
    const current = sessionRef.current;
    if (current && !current.stoppedAt) void api("/api/locations", locationResponse, body({ ...sample, sessionId: current.id })).catch(() => {});
  }

  /** Watches GPS for the active scan (or takes one fix when no scan runs). */
  function locate() {
    if (!gpsReady()) {
      setGps("needs HTTPS or localhost");
      return;
    }
    setGps("locating…");
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
    const success = (position: GeolocationPosition) => postFix(locationFrom(position, sessionRef.current?.id ?? "manual"));
    const failure = (problem: GeolocationPositionError) => setGps(problem.code === 1 ? "permission denied" : "no fix");
    stopTracking();
    if (sessionRef.current && !sessionRef.current.stoppedAt) watch.current = navigator.geolocation.watchPosition(success, failure, options);
    else navigator.geolocation.getCurrentPosition(success, failure, options);
  }

  function toggleSound(next: boolean) {
    soundRef.current = next;
    setSound(next);
    if (next) unlockBeeper();
  }

  function reset() {
    setError("");
    setAnalysisMessage("");
    setAnalysisReport("");
    setLocalCheck(null);
  }

  /** Starts a field scan; returns the session id. */
  async function start() {
    if (soundRef.current) unlockBeeper();
    setBusy(true);
    reset();
    try {
      const assigned = deviceId.trim() || null;
      const { session } = await api("/api/sessions", sessionResponse, body({ mode: "live", deviceId: assigned, cameraAllowed: !!assigned && cameraConsent }));
      setDetail(null);
      rememberScan(session.id);
      sessionRef.current = session;
      setScan(session);
      locate();
      return session.id;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not start the scan.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!activeId) return;
    setBusy(true);
    setError("");
    stopping.current = true;
    try {
      const result = await api(`/api/sessions/${activeId}/stop`, sessionResponse, body({}));
      rememberScan(null);
      sessionRef.current = result.session;
      setScan(result.session);
      stopTracking();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not stop the scan.");
    } finally {
      stopping.current = false;
      setBusy(false);
    }
  }

  /** Photo → instant local check and beep → upload with a fresh GPS fix. Starts a scan if needed. */
  async function capture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setMediaBusy(true);
    reset();
    try {
      const { blob, local } = await jpeg(file);
      setLocalCheck(local);
      if (soundRef.current) beep(local.detected ? "barrier" : "clear");
      const id = activeId ?? await start();
      if (!id) return;
      const takenAt = new Date().toISOString();
      const fix = await freshFix(id);
      if (fix) {
        showFix(fix);
        await api("/api/locations", locationResponse, body(fix)).catch(() => null);
      }
      const uploaded = await uploadJpeg("", id, blob, takenAt);
      setDetail(await api(`/api/sessions/${id}`, sessionDetail));
      // Straight to the server check so a confirmed barrier becomes a report without another tap.
      await check(uploaded.id, !!fix);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not upload the image.");
    } finally {
      setMediaBusy(false);
    }
  }

  /** Server check (local AI, or the pixel check if it is unavailable); creates a pending report when it finds a barrier. */
  async function check(captureId: string, located: boolean) {
    setAnalysisMessage("Checking the photo on the server…");
    setAnalysisReport("");
    try {
      const result = await api("/api/analyze", analyzeResponse, body({ captureId }));
      const where = result.report?.location ? "added to the map for review" : located ? "saved for review" : "saved for review without a map position (no GPS fix)";
      setAnalysisMessage(result.analysis.detected && result.report ? `Barrier found · ${where}.` : "No clear defect found. Nothing was reported.");
      setAnalysisReport(result.report?.id ?? "");
      if (result.report) reload();
    } catch (problem) {
      setAnalysisMessage("");
      setError(`${problem instanceof Error ? problem.message : "Analysis failed."} The photo is saved; tap “Check again” to retry.`);
    }
  }

  async function analyze() {
    if (!detail?.capture) return;
    setMediaBusy(true);
    setError("");
    try {
      await check(detail.capture.id, !!detail.capture.location);
    } finally {
      setMediaBusy(false);
    }
  }

  const device = detail?.device;
  const linked = !!device && Date.now() - Date.parse(device.seenAt) < 20000;
  const sample = detail?.latest;
  const ranked = rankByCurrentPriority(reports);

  return <main id="main" tabIndex={-1} className="shell page scan-page">
    <header className="page-head"><div><p className="eyebrow"><span /> Street scan</p><h1>Scan a barrier</h1><p>Take a photo. CivicScan checks it on the phone, beeps, and adds it to the map.</p></div></header>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dash-grid scan-grid">
      <section className="panel section" aria-label="Scan">
        <div className="actions">
          <label className={`button primary camera-button${mediaBusy ? " busy" : ""}`}><Camera size={19} /> {mediaBusy ? "Checking…" : "Take photo"}
            <input type="file" accept="image/*" capture="environment" onChange={capture} disabled={mediaBusy || restoring} className="sr-only" />
          </label>
          <label className="button secondary"><ImageUp size={18} /> From gallery
            <input type="file" accept="image/*" onChange={capture} disabled={mediaBusy || restoring} className="sr-only" />
          </label>
          {activeId ? <button className="button secondary" type="button" disabled={busy || mediaBusy} onClick={stop}><Square size={17} /> Stop scan</button>
            : <button className="button secondary" type="button" disabled={restoring || busy} onClick={() => void start()}><Play size={17} /> {busy ? "Starting…" : "Start scan"}</button>}
          {!activeId && <button className="button secondary" onClick={locate} type="button"><LocateFixed size={17} /> GPS</button>}
        </div>
        <p className="status-line" role="status">
          <span className={`dot${activeId ? " on" : ""}`} aria-hidden="true" />{activeId ? "Scanning" : "Ready"}
          {gps && <> · GPS {gps}</>}
          {device && <> · {device.name} {linked ? "connected" : "offline"}</>}
        </p>
        <label className="check"><input type="checkbox" checked={sound} onChange={(event) => toggleSound(event.target.checked)} /> <Volume2 size={17} aria-hidden="true" /> Beep on possible barrier</label>
        <p className="small">Photograph the surface only. Keep faces and plates out of frame. A gallery photo is placed at your current GPS position, not where it was taken.</p>

        {detail?.capture && <div className="evidence">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Latest photo of the surface" src={`/api/captures/${detail.capture.id}`} />
        </div>}
        {localCheck && <p role="status" className={`check-result${localCheck.detected ? " hit" : ""}`}><strong>{localCheck.detected ? "Possible barrier" : "No clear defect"}</strong> <small>{heuristicLabel}, verify on site · confidence {fmt(localCheck.confidence * 100, 0)}%</small></p>}
        {detail?.capture && <button type="button" className="button secondary" disabled={mediaBusy} onClick={analyze}><Cpu size={17} /> Check again</button>}
        {analysisMessage && <p role="status">{analysisMessage} {analysisReport && <Link href={`/reports?id=${analysisReport}`}>Open report</Link>}</p>}

        <details className="hardware">
          <summary className="inline"><Cpu size={16} aria-hidden="true" /> ESP32-CAM (optional)</summary>
          <label>Device ID<input value={deviceId} onChange={(event) => setDeviceId(event.target.value)} disabled={busy || !!activeId} placeholder="e.g. civicscan-001" maxLength={80} /></label>
          {deviceId.trim() && <label className="check"><input type="checkbox" checked={cameraConsent} onChange={(event) => setCameraConsent(event.target.checked)} disabled={!!activeId || busy} /> Allow event-triggered device photos</label>}
          {device && <dl className="details-grid">
            <div><dt>Distance</dt><dd>{sample?.reading.distanceMm == null ? "—" : `${fmt(sample.reading.distanceMm)} mm`}</dd></div>
            <div><dt>Candidate</dt><dd>{detail?.candidate ? `Reading ${detail.candidate.reading.sequence}` : "—"}</dd></div>
          </dl>}
        </details>
      </section>

      <section className="panel queue" aria-labelledby="scan-reports-title">
        <div className="panel-heading"><span className="tile-icon"><ListOrdered size={19} /></span><div><h2 id="scan-reports-title">Reports</h2><p>{loading ? "Loading…" : `${reports.length} · highest priority first`}</p></div></div>
        {ranked.length ? <ul className="report-list">{ranked.map((r) => <li key={r.id}><Link className="report-row" href={`/reports?id=${r.id}`}>
          <SeverityIcon level={r.severity.level} /><span><strong>{r.title}</strong><small>{severityLabel[r.severity.level]} · {categoryLabel[r.category]}{r.id === analysisReport ? " · new" : ""}</small><SyntheticTag report={r} /></span>
          <b title={priorityText(currentPriority(r))}><span className="sr-only">Priority </span>{currentPriority(r)}<span className="sr-only"> out of 100</span></b></Link></li>)}</ul>
          : !loading && <p className="empty">No reports yet.</p>}
      </section>
    </div>
    <ManualReport sessionId={activeId} captureId={detail?.capture?.id ?? null} location={location && { latitude: location.latitude, longitude: location.longitude, accuracyM: location.accuracyM }} onSaved={() => reload()} />
  </main>;
}
