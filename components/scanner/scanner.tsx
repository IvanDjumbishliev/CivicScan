"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Activity, Camera, Cpu, LocateFixed, Play, Radio, ScanLine, Square, Volume2 } from "lucide-react";
import { analyzeResponse, locationResponse, type AnalysisResult, sessionDetail, sessionResponse, type LocationSample, type Mode, type ScanSession, type SessionDetail } from "@/lib/contracts";
import { api, body, uploadJpeg } from "@/lib/contracts/client";
import { demoClient, randomDemoId } from "@/lib/sensors/demo-client";
import { syntheticLocation } from "@/lib/sensors/simulator";
import { ModeSelect } from "@/components/ui/mode-select";
import { fmt } from "@/components/ui/labels";
import { analyzePixels, heuristicLabel } from "@/lib/analysis/heuristic";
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

function locationFrom(position: GeolocationPosition, sessionId: string) {
  const { latitude, longitude, accuracy } = position.coords;
  return { sessionId, latitude, longitude, accuracyM: accuracy, timestamp: new Date(position.timestamp).toISOString() };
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

export function Scanner() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("mode") === "live" ? "live" : "demo");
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
  const soundRef = useRef(true);
  const lastCue = useRef("");
  const [location, setLocation] = useState<LocationSample | null>(null);
  const [gps, setGps] = useState("Location permission has not been requested.");
  const client = useRef<ReturnType<typeof demoClient> | null>(null);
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
        if (state.session.stoppedAt) {
          rememberScan(null);
          return;
        }
        const { session } = state;
        sessionRef.current = session;
        if (session.mode === "demo" && session.deviceId?.startsWith("browser-")) client.current = demoClient("", session.deviceId);
        setDeviceId(session.deviceId ?? "");
        setMode(session.mode);
        setCameraConsent(session.cameraAllowed);
        setDetail(state);
        setScan(session);
      } catch (problem) {
        if (!controller.signal.aborted && problem instanceof Error) setError(problem.message);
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

  useEffect(() => {
    if (!scan?.id) return;
    const id = scan.id;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function loop() {
      try {
        if (stopping.current) return;
        let state = await api(`/api/sessions/${id}`, sessionDetail, { signal: controller.signal });
        if (!state.session.stoppedAt && client.current && !controller.signal.aborted && !stopping.current) {
          await client.current.heartbeat();
          const result = await client.current.tick(state.session);
          if (result.analysis && !controller.signal.aborted && !stopping.current) {
            setAnalysisMessage(result.analysis.analysis.explanation);
            setAnalysisReport(result.analysis.report?.id ?? "");
            const reportId = result.analysis.report?.id;
            if (reportId && reportId !== lastCue.current) {
              lastCue.current = reportId;
              if (soundRef.current) beep("barrier");
            }
          }
          state = await api(`/api/sessions/${id}`, sessionDetail, { signal: controller.signal });
        }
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
        if (!controller.signal.aborted && !sessionRef.current?.stoppedAt) timer = setTimeout(loop, 1000);
      }
    }
    void loop();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [scan?.id]);

  function locate() {
    if (!window.isSecureContext || !navigator.geolocation) {
      setGps("Use HTTPS or localhost for browser GPS. Manual reports still work.");
      return;
    }
    setGps("Waiting for GPS permission and a location fix…");
    const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
    const success = (position: GeolocationPosition) => {
      const current = sessionRef.current;
      const sample = locationFrom(position, current?.id ?? "manual");
      setLocation(sample);
      setGps(`GPS fix · ±${fmt(sample.accuracyM)} m`);
      if (current && !current.stoppedAt) {
        void api("/api/locations", locationResponse, body(sample)).catch((problem: Error) => setGps(problem.message));
      }
    };
    const failure = (problem: GeolocationPositionError) => {
      setGps(problem.code === 1 ? "GPS permission was denied. You can still file a manual report." : "GPS fix unavailable. Try again outdoors or file a manual report.");
    };
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    if (activeId) watch.current = navigator.geolocation.watchPosition(success, failure, options);
    else navigator.geolocation.getCurrentPosition(success, failure, options);
  }

  function toggleSound(next: boolean) {
    soundRef.current = next;
    setSound(next);
    if (next) unlockBeeper();
  }

  async function start() {
    if (soundRef.current) unlockBeeper();
    setBusy(true);
    setError("");
    setAnalysisMessage("");
    setAnalysisReport("");
    setLocalCheck(null);
    lastCue.current = "";
    try {
      let assigned = deviceId.trim() || null;
      client.current = null;
      if (mode === "demo" && !assigned) {
        assigned = `browser-${randomDemoId()}`;
        client.current = demoClient("", assigned);
        await client.current.register();
      }
      const { session } = await api("/api/sessions", sessionResponse, body({ mode, deviceId: assigned, cameraAllowed: mode === "live" && cameraConsent }));
      setDetail(null);
      setLocation(null);
      rememberScan(session.id);
      sessionRef.current = session;
      setScan(session);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not start the scan.");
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
      const frozen = await api(`/api/sessions/${activeId}`, sessionDetail).catch(() => null);
      if (frozen) setDetail(frozen);
      rememberScan(null);
      sessionRef.current = result.session;
      setScan(result.session);
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
      watch.current = null;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not stop the scan.");
    } finally {
      stopping.current = false;
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setDeviceId("");
    setCameraConsent(false);
    setScan(null);
    setDetail(null);
    setLocation(null);
    setGps("Location permission has not been requested.");
    setError("");
    setAnalysisMessage("");
    setAnalysisReport("");
    setLocalCheck(null);
    sessionRef.current = null;
  }

  async function capture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !activeId) return;
    setMediaBusy(true);
    setError("");
    setAnalysisMessage("");
    setAnalysisReport("");
    setLocalCheck(null);
    try {
      const { blob, local } = await jpeg(file);
      setLocalCheck(local);
      if (soundRef.current) beep(local.detected ? "barrier" : "clear");
      await uploadJpeg("", activeId, blob, null);
      setDetail(await api(`/api/sessions/${activeId}`, sessionDetail));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not upload the image.");
    } finally {
      setMediaBusy(false);
    }
  }

  async function analyze() {
    if (!detail?.capture) return;
    setMediaBusy(true);
    setError("");
    setAnalysisMessage("");
    setAnalysisReport("");
    try {
      const result = await api("/api/analyze", analyzeResponse, body({ captureId: detail.capture.id }));
      setAnalysisMessage(result.analysis.explanation);
      setAnalysisReport(result.report?.id ?? "");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Analysis failed.");
    } finally {
      setMediaBusy(false);
    }
  }

  const sample = detail?.latest;
  const position = mode === "demo" ? detail?.location ?? syntheticLocation("manual", new Date().toISOString(), 0) : location;
  const linked = !!detail?.device && Date.now() - Date.parse(detail.device.seenAt) < 20000;
  const deviceStatus = detail?.device ? `${detail.device.name} · ${linked ? "Connected" : "Heartbeat stale"}` : "No device connected";
  const acceleration = sample?.reading.accelerationMps2;
  const rotation = sample?.reading.angularVelocityRadS;

  return <main id="main" tabIndex={-1} className="shell page">
    <header className="page-head"><div><p className="eyebrow"><span /> Street-level observation</p><h1>Street scan</h1><p>Walk the route and let CivicScan flag possible barriers. Stay aware of traffic and use the phone only while stationary or walking safely.</p></div><ModeSelect value={mode} onChange={switchMode} disabled={restoring || busy || !!activeId} /></header>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dash-grid scan-grid">
      <section className="panel section">
        <div className="panel-heading flush"><span className="tile-icon"><ScanLine size={20} /></span><div><h2>Scan session</h2><p>{mode === "demo" ? "Synthetic device, GPS and measurements" : "Phone GPS and optional ESP32-CAM"}</p></div></div>
        <label>Device ID<input value={deviceId} onChange={(event) => setDeviceId(event.target.value)} disabled={restoring || busy || !!activeId} placeholder={mode === "demo" ? "Optional · defaults to built-in simulator" : "Optional · e.g. civicscan-001"} maxLength={80} /></label>
        {mode === "live" && deviceId.trim() && <label className="check"><input type="checkbox" checked={cameraConsent} onChange={(event) => setCameraConsent(event.target.checked)} disabled={!!activeId || busy} /> Enable event-triggered photos on the assigned device</label>}
        <div className="actions">
          {activeId ? <button className="button secondary" type="button" disabled={busy || mediaBusy} onClick={stop}><Square size={17} /> Stop scan</button>
            : <button className="button primary" type="button" disabled={restoring || busy} onClick={start}><Play size={18} /> {restoring ? "Restoring scan…" : busy ? "Starting…" : "Start scan"}</button>}
          {mode === "live" && <button className="button secondary" onClick={locate} type="button"><LocateFixed size={18} /> {activeId ? "Enable GPS tracking" : "Get GPS fix"}</button>}
        </div>
        <label className="check"><input type="checkbox" checked={sound} onChange={(event) => toggleSound(event.target.checked)} /> <Volume2 size={17} aria-hidden="true" /> Beep and vibrate when a possible barrier is found</label>
        <p role="status" className="inline"><Radio size={17} /> {activeId ? "Scan active" : scan ? "Scan ended" : "Ready to scan"}</p>
        {scan && <p className="small break">Session {scan.id}</p>}
        <dl className="details-grid">
          <div><dt>Device</dt><dd>{deviceStatus}</dd></div>
          <div><dt>GPS</dt><dd>{mode === "live" ? gps : detail?.location ? `Simulated fix · ±${fmt(detail.location.accuracyM)} m` : "Waiting for simulated fix"}</dd></div>
          <div><dt>Distance sensor</dt><dd>{detail?.device?.capabilities?.distance ? "Available" : "Unavailable"}</dd></div>
          <div><dt>Motion sensor</dt><dd>{detail?.device?.capabilities?.motion ? "Available" : "Unavailable"}</dd></div>
          <div><dt>Device camera</dt><dd>{detail?.device?.capabilities?.camera ? "Available" : "Unavailable"}</dd></div>
          <div><dt>Matched GPS</dt><dd>{sample?.location ? `±${fmt(sample.location.sample.accuracyM)} m · ${sample.location.deltaMs} ms apart` : "Unresolved"}</dd></div>
        </dl>
      </section>
      <section className="panel section">
        <div className="panel-heading flush"><span className="tile-icon"><Activity size={20} /></span><div><h2>Latest evidence</h2><p>{mode === "demo" ? "Synthetic sensor stream" : "Experimental measurements"}</p></div></div>
        <dl className="details-grid">
          <div><dt>Distance</dt><dd>{sample?.reading.distanceMm == null ? "Unavailable" : `${fmt(sample.reading.distanceMm)} mm`}</dd></div>
          <div><dt>Acceleration x/y/z</dt><dd>{acceleration ? `${fmt(acceleration.x, 2)} / ${fmt(acceleration.y, 2)} / ${fmt(acceleration.z, 2)} m/s²` : "Unavailable"}</dd></div>
          <div><dt>Rotation x/y/z</dt><dd>{rotation ? `${fmt(rotation.x, 2)} / ${fmt(rotation.y, 2)} / ${fmt(rotation.z, 2)} rad/s` : "Unavailable"}</dd></div>
          <div><dt>Candidate detection</dt><dd>{detail?.candidate ? `Deviation flagged · reading ${detail.candidate.reading.sequence}` : "No recent candidate"}</dd></div>
        </dl>
        {detail?.capture ? <div className="evidence">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={mode === "demo" ? "Synthetic surface evidence" : "Latest infrastructure evidence"} src={`/api/captures/${detail.capture.id}`} />
        </div> : <p className="inline muted"><Camera size={18} /> No image captured</p>}
        {mode === "live" && !!activeId && <label className="file-label">Photograph infrastructure only. Keep faces and license plates out of the frame.
          <input type="file" accept="image/*" capture="environment" onChange={capture} disabled={mediaBusy} />
        </label>}
        {mode === "live" && detail?.capture && <div><p className="small">The CivicScan server re-runs the same local pixel check and, if it finds a possible barrier, adds a pending report to the map. No image is sent to an AI service.</p><button type="button" className="button secondary" disabled={mediaBusy} onClick={analyze}><Cpu size={17} /> Check image &amp; report</button></div>}
        {localCheck && <p role="status" className="small"><strong>{heuristicLabel} on this phone: {localCheck.detected ? "possible barrier" : "no clear defect"}.</strong> {localCheck.explanation}</p>}
        {analysisMessage && <p role="status">{analysisMessage} {analysisReport && <Link href={`/reports?mode=${mode}&id=${analysisReport}`}>Review report</Link>}</p>}
      </section>
    </div>
    <ManualReport key={mode} mode={mode} sessionId={scan?.id ?? null} captureId={detail?.capture?.id ?? null} location={position && { latitude: position.latitude, longitude: position.longitude, accuracyM: position.accuracyM }} />
  </main>;
}
