import { z } from "zod";
import * as contract from "@/lib/contracts";
import { repository } from "@/lib/database";
import { activeSession, locateCapture, locateReading, makeReport, now, sessionDetail } from "@/lib/database/observations";
import { detectCandidate } from "@/lib/sensors/candidate";
import { estimateImpact, demoAssumptions, imageAssumptions } from "@/lib/impact";
import { demoProvider, liveProvider } from "@/lib/analysis";
import { nearbyReport } from "@/lib/analysis/fusion";
import { detectWithYolo, summarizeYolo, yoloConfig } from "@/lib/analysis/yolo";
import type { TactileSighting } from "@/lib/analysis/tactile";
import { tactileMap } from "@/lib/analysis/tactile-route";
import { HttpError, json, readBody, reply, required, requireDevice, requireSameOrigin } from "./http";
import { fifoQueue, latestOnlyQueue, photoFingerprint, similarityGate } from "./auto-check";

function ensureActive(session: contract.ScanSession) {
  if (session.stoppedAt) throw new HttpError(409, "session_stopped", "The scan session has ended");
}
function ensureAssigned(session: contract.ScanSession, deviceId: string) {
  if (session.deviceId !== deviceId) throw new HttpError(409, "device_mismatch", "Device is not assigned to this session");
}
function reportLocation(capture: contract.ImageCapture | null) {
  if (!capture?.location) return null;
  return contract.coordinates.parse(capture.location.sample);
}
// How recently a pothole report must have been created to still sound the device's alert; a
// little longer than the device's own poll interval, so a single poll reliably catches it.
const holeAlertWindowMs = 8000;
/**
 * First, fast phase for the device buzzer: a YOLO-only check (~5 s) on each distinct device photo raises the
 * session's alert as soon as it sees a pothole, instead of after the full YOLO + Ollama check (1-2 min on a
 * CPU). The pixel heuristic was not used: it fired on 81% of real ESP32 corridor photos. Reports still come
 * only from the full check.
 */
const quickAlerts = new Map<string, number>();
/** Device photos whose quick check raised an alert; a near-duplicate of one keeps the alert going. */
const alertedPhotos = new Set<string>();

export const commands = {
  health: () => reply({ status: "ok", schemaVersion: 1 }),

  async register(request: Request) {
    requireSameOrigin(request);
    const input = await json(request, contract.registration);
    requireDevice(request, input.mode);
    const db = repository();
    return db.transaction(() => {
      const old = db.get("device", input.id);
      if (old && old.mode !== input.mode) throw new HttpError(409, "mode_mismatch", "Device ID already belongs to another mode");
      const device = { ...input, seenAt: now(), uptimeMs: old?.uptimeMs ?? null, capabilities: old?.capabilities ?? null };
      db.save("device", device.id, device.mode, device);
      return reply({ device }, old ? 200 : 201);
    });
  },

  async heartbeat(request: Request) {
    requireSameOrigin(request);
    const input = await json(request, contract.heartbeat);
    const db = repository();
    return db.transaction(() => {
      const current = required(db.get("device", input.deviceId), "Device");
      requireDevice(request, current.mode);
      const device = { ...current, seenAt: now(), uptimeMs: input.uptimeMs, capabilities: input.capabilities };
      db.save("device", device.id, device.mode, device);
      return reply({ device });
    });
  },

  activeSession(request: Request) {
    const deviceId = contract.id.parse(new URL(request.url).searchParams.get("deviceId"));
    const db = repository();
    const device = required(db.get("device", deviceId), "Device");
    requireDevice(request, device.mode);
    return reply({ session: activeSession(db, deviceId) });
  },

  deviceAlert(request: Request) {
    const deviceId = contract.id.parse(new URL(request.url).searchParams.get("deviceId"));
    const db = repository();
    const device = required(db.get("device", deviceId), "Device");
    requireDevice(request, device.mode);
    const session = activeSession(db, deviceId);
    if (!session) return reply({ hole: false });
    const cutoff = Date.now() - holeAlertWindowMs;
    const hole = (quickAlerts.get(session.id) ?? 0) >= cutoff || db.list("report", session.mode).some((report) =>
      report.sessionId === session.id && report.evidence?.image.category === "pothole" && Date.parse(report.createdAt) >= cutoff);
    return reply({ hole });
  },

  async startSession(request: Request) {
    requireSameOrigin(request);
    const input = await json(request, contract.sessionInput);
    const db = repository();
    return db.transaction(() => {
      if (input.deviceId) {
        const device = required(db.get("device", input.deviceId), "Device");
        if (device.mode !== input.mode) throw new HttpError(409, "mode_mismatch", "Device and session must use the same mode");
        // One device, one scan: a new scan (say, from another phone) takes the device over and ends the old one.
        const previous = activeSession(db, device.id);
        if (previous) db.save("session", previous.id, previous.deviceId ?? "", { ...previous, stoppedAt: now() });
      }
      const session = { ...input, id: crypto.randomUUID(), startedAt: now(), stoppedAt: null };
      db.save("session", session.id, session.deviceId ?? "", session);
      return reply({ session }, 201);
    });
  },

  session(_request: Request, id: string) {
    const db = repository();
    return reply(sessionDetail(db, required(db.get("session", id), "Session")));
  },

  stopSession(request: Request, id: string) {
    requireSameOrigin(request);
    const db = repository();
    return db.transaction(() => {
      const old = required(db.get("session", id), "Session");
      const session = { ...old, stoppedAt: old.stoppedAt ?? now() };
      db.save("session", id, session.deviceId ?? "", session);
      return reply({ session });
    });
  },

  async telemetry(request: Request) {
    requireSameOrigin(request);
    const batch = await json(request, contract.telemetryBatch);
    const db = repository();
    const receivedAt = now();
    return db.transaction(() => {
      const session = required(db.get("session", batch.sessionId), "Session");
      requireDevice(request, session.mode);
      ensureAssigned(session, batch.deviceId);
      ensureActive(session);
      const history = db.list("telemetry", session.id, 100);
      let accepted = 0;
      for (const reading of batch.readings) {
        const key = `${session.id}/${batch.bootId ?? "legacy"}/${reading.sequence}`;
        if (db.get("telemetry", key)) continue;
        const candidate = detectCandidate(reading, history.filter((item) => item.bootId === batch.bootId));
        const evidence = { bootId: batch.bootId, reading, receivedAt, candidate, location: null };
        db.save("telemetry", key, session.id, evidence);
        history.unshift(evidence);
        accepted++;
      }
      return reply({ accepted, latest: history[0] ? locateReading(db, session.id, history[0]) : null });
    });
  },

  async location(request: Request) {
    requireSameOrigin(request);
    const location = await json(request, contract.locationSample);
    const db = repository();
    return db.transaction(() => {
      ensureActive(required(db.get("session", location.sessionId), "Session"));
      db.save("location", `${location.sessionId}/${location.timestamp}`, location.sessionId, location);
      return reply({ location }, 201);
    });
  },

  async capture(request: Request) {
    requireSameOrigin(request);
    const contentType = request.headers.get("content-type");
    if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) throw new HttpError(415, "media_type", "Use multipart/form-data");
    const limit = Number(process.env.CIVICSCAN_MAX_JPEG_BYTES || 1048576);
    if (!Number.isSafeInteger(limit) || limit < 1024 || limit > 10 * 1024 * 1024) throw new HttpError(503, "upload_unconfigured", "Invalid JPEG size limit");
    const body = await readBody(request, limit + 16 * 1024);
    let form: FormData;
    try { form = await new Response(new Uint8Array(body), { headers: { "Content-Type": contentType } }).formData(); }
    catch { throw new HttpError(400, "invalid_multipart", "Malformed multipart upload"); }
    const integer = (key: string) => {
      const value = form.get(key);
      return typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value ?? undefined;
    };
    const input = contract.captureInput.parse({
      sessionId: form.get("sessionId"), deviceId: form.get("deviceId") ?? undefined,
      timestamp: form.get("timestamp") || null, uptimeMs: integer("uptimeMs"), sequence: integer("sequence"), bootId: form.get("bootId") ?? undefined,
    });
    const image = form.get("image");
    if (!image || typeof image === "string" || image.type !== "image/jpeg") throw new HttpError(415, "media_type", "Attach a JPEG in the image field");
    if (image.size > limit) throw new HttpError(413, "too_large", "JPEG exceeds the configured size limit");
    const bytes = new Uint8Array(await image.arrayBuffer());
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) {
      throw new HttpError(415, "media_type", "Invalid JPEG envelope");
    }
    const db = repository();
    const { capture, autoCheck } = db.transaction(() => {
      const session = required(db.get("session", input.sessionId), "Session");
      if (input.deviceId) {
        requireDevice(request, session.mode);
        ensureAssigned(session, input.deviceId);
        if (session.mode === "live" && !session.cameraAllowed) throw new HttpError(403, "camera_disabled", "This session has not enabled device photos");
      }
      ensureActive(session);
      const capture = { ...input, id: crypto.randomUUID(), bytes: bytes.length, receivedAt: now() };
      db.save("capture", capture.id, session.id, capture);
      db.saveImage(capture.id, bytes);
      return { capture: locateCapture(db, capture), autoCheck: session.mode === "live" && !!input.deviceId };
    });
    // Device photos are checked on the server without a tap: the wearer should not have to use the phone.
    if (autoCheck) void queueDevicePhoto(capture.id, capture.sessionId);
    return reply({ capture }, 201);
  },

  async photo(_request: Request, id: string) {
    const db = repository();
    const bytes = await storedPhoto(db, id);
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  },

  reports(request: Request) {
    const raw = new URL(request.url).searchParams.get("mode");
    const mode = raw === null ? "demo" : contract.mode.parse(raw);
    return reply({ reports: repository().list("report", mode) });
  },

  async tactile(request: Request) {
    const capture = new URL(request.url).searchParams.get("capture");
    if (capture !== null) return reply({ sighting: repository().get("tactile", contract.id.parse(capture)) });
    const raw = new URL(request.url).searchParams.get("mode");
    const mode = raw === null ? "demo" : contract.mode.parse(raw);
    return reply(await tactileMap(repository().list("tactile", mode)));
  },

  async createReport(request: Request) {
    requireSameOrigin(request);
    const input = await json(request, contract.reportInput);
    const db = repository();
    return db.transaction(() => {
      const capture = input.captureId ? locateCapture(db, required(db.get("capture", input.captureId), "Capture")) : null;
      const sessionId = input.sessionId ?? capture?.sessionId ?? null;
      if (sessionId) {
        const session = required(db.get("session", sessionId), "Session");
        if (session.mode !== input.mode || (capture && capture.sessionId !== sessionId)) throw new HttpError(409, "mode_mismatch", "Report, session and capture must belong together");
      }
      const report = makeReport({ ...input, sessionId, location: input.location ?? reportLocation(capture) }, "manual");
      db.save("report", report.id, report.mode, report);
      return reply({ report }, 201);
    });
  },

  report(_request: Request, id: string) {
    return reply({ report: required(repository().get("report", id), "Report") });
  },

  async patchReport(request: Request, id: string) {
    requireSameOrigin(request);
    const changes = await json(request, contract.reportPatch);
    const db = repository();
    return db.transaction(() => {
      const report = { ...required(db.get("report", id), "Report"), ...changes, updatedAt: now() };
      report.impact = estimateImpact(report.assumptions, report.severity.level);
      db.save("report", id, report.mode, report);
      return reply({ report });
    });
  },

  async analyze(request: Request) {
    requireSameOrigin(request);
    const { captureId } = await json(request, contract.analyzeInput);
    const { analysis, report, created } = await analyzeCapture(captureId);
    return reply({ analysis, report }, created ? 201 : 200);
  },
};

/**
 * Checks one stored photo and files a pending report when a barrier is found. Shared by POST
 * /api/analyze and the automatic check of device photos.
 */
export async function analyzeCapture(captureId: string): Promise<{ analysis: contract.AnalysisResult; report: contract.InfrastructureReport | null; created: boolean }> {
  const db = repository();
  const stored = required(db.get("capture", captureId), "Capture");
  const session = required(db.get("session", stored.sessionId), "Session");
  const existing = () => db.list("report", session.mode).find((report) => report.captureId === captureId && report.evidence);
  const prior = existing();
  if (prior?.evidence) return { analysis: prior.evidence.image, report: prior, created: false };
  const provider = session.mode === "demo" ? demoProvider : liveProvider();
  const { tactile, ...analysis } = await provider.analyze(await storedPhoto(db, captureId));
  if (tactile) saveTactileSighting(captureId, stored, session, tactile);
  if (!analysis.detected || analysis.confidence < 0.5) return { analysis, report: null, created: false };
  return db.transaction(() => {
    const capture = locateCapture(db, stored);
    const candidate = capture.deviceId !== undefined && capture.sequence !== undefined
      && (db.get("telemetry", `${session.id}/${capture.bootId ?? "legacy"}/${capture.sequence}`)?.candidate ?? false);
    const report = makeReport({
      mode: session.mode, title: analysis.category.replaceAll("-", " "),
      description: session.mode === "demo" ? analysis.explanation
        : `${analysis.explanation} Accessibility impact starts at the ${analysis.category.replaceAll("-", " ")} default (${imageAssumptions(analysis.category).accessibility}); footfall is unknown. Adjust after review.`.slice(0, 1000),
      category: analysis.category, severity: analysis.severity, sessionId: session.id, captureId,
      assumptions: session.mode === "demo" ? demoAssumptions : imageAssumptions(analysis.category), location: reportLocation(capture),
    }, session.mode === "demo" ? "synthetic" : "image-analysis", { candidate, image: analysis, synchronization: capture.location });
    const duplicate = existing() ?? nearbyReport(report, db.list("report", session.mode).filter((item) => item.evidence));
    if (duplicate) return { analysis, report: duplicate, created: false };
    db.save("report", report.id, report.mode, report);
    return { analysis, report, created: true };
  });
}

/**
 * A stored photo as the app shows and analyses it. With CIVICSCAN_DEVICE_ROTATE_180=true, ESP32 photos are
 * turned 180° (for a camera mounted upside down), so the AI, the scan page, the reports and the red tactile
 * outline all use the same upright image. Phone photos are never rotated; the stored original is unchanged.
 */
async function storedPhoto(db: ReturnType<typeof repository>, captureId: string): Promise<Uint8Array> {
  const bytes = required(db.image(captureId), "JPEG");
  if (process.env.CIVICSCAN_DEVICE_ROTATE_180 !== "true" || !db.get("capture", captureId)?.deviceId) return bytes;
  try {
    const { default: sharp } = await import("sharp");
    return new Uint8Array(await sharp(bytes).rotate(180).jpeg({ quality: 90 }).toBuffer());
  } catch {
    return bytes;
  }
}

/** Tactile paving is map context only (the yellow line), never a report. It needs a GPS match for the photo. */
function saveTactileSighting(captureId: string, stored: Omit<contract.ImageCapture, "location">, session: contract.ScanSession, { confidence, regions }: { confidence: number; regions: TactileSighting["regions"] }) {
  const db = repository();
  const located = locateCapture(db, stored);
  // Without a GPS match the photo still gets its red outline on the scan page, but no map position.
  const sample = located.location?.sample;
  const sighting: TactileSighting = {
    captureId, sessionId: session.id, mode: session.mode, capturedAt: stored.timestamp ?? sample?.timestamp ?? stored.receivedAt,
    latitude: sample?.latitude ?? null, longitude: sample?.longitude ?? null, accuracyM: sample?.accuracyM ?? null, confidence, regions,
  };
  db.save("tactile", captureId, session.mode, sighting);
}

/** Device photos arrive every ~3 s; each distinct photo is checked in arrival order (see queueDevicePhoto). */
const autoChecks = fifoQueue(async (captureId) => {
  const { analysis, report, created } = await analyzeCapture(captureId);
  console.info(`[auto-check] ${captureId}: ${analysis.detected ? analysis.category : "nothing found"}${report ? created ? `, new report ${report.id}` : `, same as report ${report.id}` : ""}`);
}, (captureId, problem) => console.warn(`[auto-check] ${captureId} failed: ${problem instanceof Error ? problem.message : String(problem)}`), {
  onDrop: (captureId) => console.warn(`[auto-check] ${captureId}: dropped, more than 300 photos waiting`),
});
const photoGate = similarityGate();

/** YOLO-only check of one device photo; a pothole >= 0.5 raises the buzzer alert for the scan. Off without CIVICSCAN_YOLO_URL. */
export async function quickCheckDevicePhoto(captureId: string, sessionId: string, fetcher: typeof fetch = fetch) {
  const config = yoloConfig();
  if (!config) return false;
  const { default: sharp } = await import("sharp");
  const jpeg = await sharp(await storedPhoto(repository(), captureId)).resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  const startedAt = Date.now();
  const { pothole } = summarizeYolo(await detectWithYolo(new Uint8Array(jpeg), config, fetcher));
  if (!pothole) return false;
  quickAlerts.set(sessionId, Date.now());
  alertedPhotos.add(captureId);
  console.info(`[quick-check] ${captureId}: YOLO pothole ${pothole.confidence.toFixed(2)} after ${Date.now() - startedAt} ms, buzzer alert raised`);
  return true;
}

/** Only the newest waiting photo gets a quick check: a buzz for a photo taken a minute ago is useless. */
const quickChecks = latestOnlyQueue(async (item) => {
  const [captureId, sessionId] = item.split("|");
  await quickCheckDevicePhoto(captureId, sessionId);
}, (item, problem) => console.warn(`[quick-check] ${item.split("|")[0]} failed: ${problem instanceof Error ? problem.message : String(problem)}`));

/** Every distinct device photo is checked in order; a near-duplicate of the last checked one is skipped (and logged). */
async function queueDevicePhoto(captureId: string, sessionId: string) {
  try {
    const decision = photoGate.decide(sessionId, captureId, await photoFingerprint(required(repository().image(captureId), "JPEG")));
    if (!decision.check) {
      if (decision.sameAs && alertedPhotos.has(decision.sameAs)) quickAlerts.set(sessionId, Date.now());
      console.info(`[auto-check] ${captureId}: skipped, nearly the same as ${decision.sameAs} (difference ${decision.distance}/64)`);
      return;
    }
  } catch (problem) {
    console.warn(`[auto-check] ${captureId}: could not compare with the previous photo (${problem instanceof Error ? problem.message : String(problem)}); checking it anyway`);
  }
  quickChecks.push(`${captureId}|${sessionId}`);
  const waiting = autoChecks.push(captureId);
  console.info(`[auto-check] ${captureId}: queued, ${waiting} waiting`);
}

export const routeId = z.object({ id: contract.id });
