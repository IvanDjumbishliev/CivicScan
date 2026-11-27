import type { ImageCapture, ReportInput, InfrastructureReport, ScanSession, ReadingEvidence } from "@/lib/contracts";
import { estimateImpact } from "@/lib/impact";
import { nearestLocation } from "@/lib/synchronization";
import type { Repository } from ".";

export const now = () => new Date().toISOString();

export function locateCapture(db: Repository, capture: Omit<ImageCapture, "location">): ImageCapture {
  return { ...capture, location: nearestLocation(capture.sessionId, capture.timestamp, capture.receivedAt, db.list("location", capture.sessionId)) };
}
export function locateReading(db: Repository, sessionId: string, reading: ReadingEvidence): ReadingEvidence {
  return { ...reading, location: nearestLocation(sessionId, reading.reading.timestamp, reading.receivedAt, db.list("location", sessionId)) };
}
export function activeSession(db: Repository, deviceId: string) {
  return db.list("session", deviceId).find((session) => !session.stoppedAt) ?? null;
}
export function sessionDetail(db: Repository, session: ScanSession) {
  const history = db.list("telemetry", session.id, 500);
  const latest = history[0];
  const candidate = history.find((item) => item.candidate);
  const capture = db.list("capture", session.id, 1)[0];
  const locations = db.list("location", session.id).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return {
    session,
    device: session.deviceId ? db.get("device", session.deviceId) : null,
    latest: latest ? locateReading(db, session.id, latest) : null,
    candidate: candidate ? locateReading(db, session.id, candidate) : null,
    capture: capture ? locateCapture(db, capture) : null,
    location: locations[0] ?? null,
  };
}
export function makeReport(input: ReportInput, source: InfrastructureReport["source"], evidence: InfrastructureReport["evidence"] = null): InfrastructureReport {
  const timestamp = now();
  return { ...input, source, evidence, id: crypto.randomUUID(), createdAt: timestamp, updatedAt: timestamp, status: "pending", impact: estimateImpact(input.assumptions, input.severity.level) };
}
