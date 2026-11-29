import { z } from "zod";

export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const timestamp = z.iso.datetime();
export const mode = z.enum(["demo", "live"]);
export const category = z.enum(["pothole", "uneven-road", "damaged-sidewalk", "accessibility-obstacle", "other"]);
export const level = z.enum(["low", "moderate", "high", "critical"]);
export const status = z.enum(["pending", "reviewed", "resolved"]);
const confidence = z.number().min(0).max(1);
const text = z.string().trim().min(1).max(1000);
const vector = z.object({ x: z.number(), y: z.number(), z: z.number() });

export const registration = z.object({ id, name: z.string().trim().min(1).max(80), mode });
export const capabilities = z.object({ distance: z.boolean(), motion: z.boolean(), camera: z.boolean() });
export const heartbeat = z.object({ deviceId: id, uptimeMs: z.number().int().nonnegative(), capabilities });
export const device = registration.extend({ seenAt: timestamp, uptimeMs: heartbeat.shape.uptimeMs.nullable(), capabilities: capabilities.nullable() });

export const sessionInput = z.object({ mode, deviceId: id.nullable().default(null), cameraAllowed: z.boolean().default(false) });
export const scanSession = z.object({ id, mode, deviceId: id.nullable(), cameraAllowed: z.boolean().default(false), startedAt: timestamp, stoppedAt: timestamp.nullable() });
export const sensorReading = z.object({
  sequence: z.number().int().nonnegative(),
  uptimeMs: z.number().int().nonnegative(),
  timestamp: timestamp.nullable(),
  distanceMm: z.number().min(0).max(10000).nullable(),
  accelerationMps2: vector.nullable(),
  angularVelocityRadS: vector.nullable(),
});
export const telemetryBatch = z.object({ schemaVersion: z.literal(1), deviceId: id, sessionId: id, bootId: id.optional(), readings: z.array(sensorReading).min(1).max(100) }).superRefine(({ readings }, ctx) => {
  for (let i = 1; i < readings.length; i++) {
    if (readings[i].sequence <= readings[i - 1].sequence || readings[i].uptimeMs < readings[i - 1].uptimeMs) {
      ctx.addIssue({ code: "custom", path: ["readings", i], message: "Readings must be ordered by increasing sequence and nondecreasing uptime" });
    }
  }
});

export const coordinates = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().nonnegative() });
export const locationSample = coordinates.extend({ sessionId: id, timestamp });
export const match = z.object({ sample: locationSample, deltaMs: z.number().nonnegative(), timeUncertaintyMs: z.number().nonnegative() });
export const captureInput = z.object({ sessionId: id, deviceId: id.optional(), timestamp: timestamp.nullable(), uptimeMs: z.number().int().nonnegative().optional(), sequence: z.number().int().nonnegative().optional(), bootId: id.optional() });
export const imageCapture = captureInput.extend({ id, receivedAt: timestamp, bytes: z.number().int().positive(), location: match.nullable() });

export const severityAssessment = z.object({ level, confidence, explanation: text });
export const assumptions = z.object({
  peoplePerDay: z.number().int().min(0).max(1e7),
  delaySeconds: z.number().min(0).max(86400),
  daysPerYear: z.number().int().min(0).max(366),
  accessibility: confidence,
  confidence,
});
const timeUnits = z.object({ personMinutes: z.number().nonnegative(), personHours: z.number().nonnegative(), personDays: z.number().nonnegative(), personYears: z.number().nonnegative() });
export const impactEstimate = z.object({ assumptions, daily: timeUnits, annual: timeUnits, priority: z.number().min(0).max(100) });
export const analysisResult = z.object({ detected: z.boolean(), category, confidence, severity: severityAssessment, explanation: text });
export const reportInput = z.object({
  mode, title: z.string().trim().min(1).max(120), description: text,
  category, severity: severityAssessment, assumptions,
  location: coordinates.nullable().default(null),
  sessionId: id.nullable().default(null),
  captureId: id.nullable().default(null),
});
export const reportPatch = reportInput.pick({ title: true, description: true, category: true, severity: true, assumptions: true }).extend({ location: coordinates.nullable(), status }).partial().refine((value) => Object.keys(value).length > 0, "Supply at least one editable field");
export const infrastructureReport = reportInput.extend({
  id, createdAt: timestamp, updatedAt: timestamp, status,
  source: z.enum(["manual", "synthetic", "image-analysis"]),
  impact: impactEstimate,
  evidence: z.object({ candidate: z.boolean(), image: analysisResult, synchronization: match.nullable() }).nullable(),
});

export type Device = z.infer<typeof device>;
export type ScanSession = z.infer<typeof scanSession>;
export type TelemetryBatch = z.infer<typeof telemetryBatch>;
export type SensorReading = z.infer<typeof sensorReading>;
export type LocationSample = z.infer<typeof locationSample>;
export type ImageCapture = z.infer<typeof imageCapture>;
export type InfrastructureReport = z.infer<typeof infrastructureReport>;
export type SeverityAssessment = z.infer<typeof severityAssessment>;
export type ImpactEstimate = z.infer<typeof impactEstimate>;
export type Assumptions = z.infer<typeof assumptions>;
export type AnalysisResult = z.infer<typeof analysisResult>;
export type Mode = z.infer<typeof mode>;
export type ReportInput = z.infer<typeof reportInput>;

export const readingEvidence = z.object({ bootId: id.optional(), reading: sensorReading, receivedAt: timestamp, candidate: z.boolean(), location: match.nullable() });
export const sessionDetail = z.object({ session: scanSession, device: device.nullable(), latest: readingEvidence.nullable(), candidate: readingEvidence.nullable(), capture: imageCapture.nullable(), location: locationSample.nullable() });
export const reportsResponse = z.object({ reports: z.array(infrastructureReport) });
export const errorResponse = z.object({ error: z.object({ code: z.string(), message: z.string(), issues: z.array(z.object({ path: z.string(), message: z.string() })).optional() }) });

export type SessionDetail = z.infer<typeof sessionDetail>;
export type ReadingEvidence = z.infer<typeof readingEvidence>;

export const analyzeInput = z.object({ captureId: id });
export const registerResponse = z.object({ device });
export const activeSessionResponse = z.object({ session: scanSession.nullable() });
export const sessionResponse = z.object({ session: scanSession });
export const telemetryResponse = z.object({ accepted: z.number().int().nonnegative(), latest: readingEvidence.nullable() });
export const locationResponse = z.object({ location: locationSample });
export const captureResponse = z.object({ capture: imageCapture });
export const reportResponse = z.object({ report: infrastructureReport });
export const analyzeResponse = z.object({ analysis: analysisResult, report: infrastructureReport.nullable() });
export const healthResponse = z.object({ status: z.literal("ok"), schemaVersion: z.literal(1) });
// Polled by the device, separately from active-session: whether a pothole was found recently in
// a photo from the device's current session, so it can sound a distinct alert on its buzzer.
export const deviceAlertResponse = z.object({ hole: z.boolean() });
