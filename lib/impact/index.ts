import type { Assumptions, ImpactEstimate, InfrastructureReport, SeverityAssessment } from "@/lib/contracts";

export { isOpen, summarizeReports, type ReportSummary } from "./summary";

/** Priority score (0–100) at or above which an open report counts as high priority. */
export const highPriorityThreshold = 70;

export const emptyAssumptions: Assumptions = { peoplePerDay: 0, delaySeconds: 0, daysPerYear: 365, accessibility: 0, confidence: 0 };
export const demoAssumptions: Assumptions = { peoplePerDay: 200, delaySeconds: 30, daysPerYear: 365, accessibility: 0.6, confidence: 0.5 };

/**
 * Accessibility starting values for reports created from a photo, taken from the team rubric in the
 * report form (0.75 = "likely trip or collision", 0.5 = "forces a detour or unexpected contact").
 * A category default, not a measurement: confidence stays low, footfall and delay stay unknown (0),
 * and reviewers are expected to adjust it.
 */
export const categoryAccessibility: Record<InfrastructureReport["category"], number> = {
  pothole: 0.75, "damaged-sidewalk": 0.75, "accessibility-obstacle": 0.75, "uneven-road": 0.5, other: 0.25,
};
export const imageAssumptions = (category: InfrastructureReport["category"]): Assumptions =>
  ({ ...emptyAssumptions, accessibility: categoryAccessibility[category], confidence: 0.25 });
export const severityValues: Record<SeverityAssessment["level"], number> = { low: 0.25, moderate: 0.5, high: 0.75, critical: 1 };

export type PriorityConfig = {
  /** Weight of the accessibility impact assumption (0–1). */
  accessibility: number;
  /** Weight of the physical severity level. */
  severity: number;
  /** Weight of disruption: annual person-minutes, saturating at annualMinutesAtMaximum. */
  time: number;
  annualMinutesAtMaximum: number;
  /** Optional minimum score for critical barriers with substantial accessibility impact. Omitted means no minimum. */
  safetyFloor?: { score: number; minimumAccessibility: number };
};

/**
 * Team-chosen weights, not a validated model. Accessibility for people navigating without sight
 * leads and physical severity follows. Time lost (people per day × delay) is no longer part of the score
 * or shown anywhere: the team found the estimate meaningless. Its weight is 0, and the stored assumption
 * fields stay only so existing reports remain valid. Confidence values are reported separately and never
 * change the score.
 */
export const defaultPriorityConfig: PriorityConfig = {
  accessibility: 0.53, severity: 0.47, time: 0, annualMinutesAtMaximum: 73000,
  safetyFloor: { score: highPriorityThreshold, minimumAccessibility: 0.5 },
};

type Part = { input: number; weight: number; exactPoints: number; points: number };
export type PriorityExplanation = {
  accessibility: Part;
  severity: Part;
  disruption: Part;
  /** Points added by the safety minimum; 0 when it did not raise the score. */
  safetyFloorPoints: number;
  /** accessibility.points + severity.points + disruption.points + safetyFloorPoints. */
  priority: number;
};

function units(personMinutes: number) {
  return { personMinutes, personHours: personMinutes / 60, personDays: personMinutes / 1440, personYears: personMinutes / 525600 };
}

const dailyMinutes = (assumptions: Assumptions) => assumptions.peoplePerDay * assumptions.delaySeconds / 60;
const annualMinutes = (assumptions: Assumptions) => dailyMinutes(assumptions) * assumptions.daysPerYear;

function validate(config: PriorityConfig) {
  const weights = [config.accessibility, config.severity, config.time];
  const numbers = [...weights, config.annualMinutesAtMaximum, ...(config.safetyFloor ? [config.safetyFloor.score, config.safetyFloor.minimumAccessibility] : [])];
  if (numbers.some((value) => !Number.isFinite(value) || value < 0) || weights.reduce((a, b) => a + b, 0) <= 0 || config.annualMinutesAtMaximum <= 0
    || (config.safetyFloor && (config.safetyFloor.score > 100 || config.safetyFloor.minimumAccessibility > 1))) {
    throw new RangeError("Priority weights and annual time normalization must be valid");
  }
}

/**
 * Breaks a priority score into whole-point contributions. Exact contributions are rounded with the
 * largest-remainder method so the displayed parts always add up to the final score.
 */
export function explainPriority(assumptions: Assumptions, severity: SeverityAssessment["level"], config: PriorityConfig = defaultPriorityConfig): PriorityExplanation {
  validate(config);
  const total = config.accessibility + config.severity + config.time;
  const inputs = { accessibility: assumptions.accessibility, severity: severityValues[severity], disruption: Math.min(1, annualMinutes(assumptions) / config.annualMinutesAtMaximum) };
  const weights = { accessibility: config.accessibility / total, severity: config.severity / total, disruption: config.time / total };
  const keys = ["accessibility", "severity", "disruption"] as const;
  const exact = keys.map((key) => weights[key] * inputs[key] * 100);
  const base = Math.min(100, Math.round(exact.reduce((a, b) => a + b, 0)));
  const points = exact.map(Math.floor);
  const order = keys.map((_, i) => i).sort((a, b) => (exact[b] - points[b]) - (exact[a] - points[a]) || a - b);
  for (let i = 0, missing = base - points.reduce((a, b) => a + b, 0); i < missing; i++) points[order[i]]++;

  const floor = config.safetyFloor;
  const floorApplies = !!floor && severity === "critical" && assumptions.accessibility >= floor.minimumAccessibility;
  const safetyFloorPoints = floorApplies ? Math.max(0, Math.round(floor.score) - base) : 0;
  const part = (i: number): Part => ({ input: inputs[keys[i]], weight: weights[keys[i]], exactPoints: exact[i], points: points[i] });
  return { accessibility: part(0), severity: part(1), disruption: part(2), safetyFloorPoints, priority: base + safetyFloorPoints };
}

export function estimateImpact(assumptions: Assumptions, severity: SeverityAssessment["level"], config: PriorityConfig = defaultPriorityConfig): ImpactEstimate {
  return { assumptions, daily: units(dailyMinutes(assumptions)), annual: units(annualMinutes(assumptions)), priority: explainPriority(assumptions, severity, config).priority };
}

/** The report fields the priority formula reads. */
export type PriorityInputs = Pick<InfrastructureReport, "assumptions" | "severity">;

/**
 * Priority under the current formula. Stored `impact.priority` values keep whatever formula was
 * current when the report was last saved, so every screen ranks, counts and displays this value
 * instead. Stored report fields are never changed.
 */
export function currentPriority(report: PriorityInputs) {
  return explainPriority(report.assumptions, report.severity.level).priority;
}

/** Returns a copy sorted by current priority, highest first. Ties keep their original order. */
export function rankByCurrentPriority<T extends PriorityInputs>(reports: readonly T[]): T[] {
  return reports.map((report) => ({ report, priority: currentPriority(report) }))
    .sort((a, b) => b.priority - a.priority).map(({ report }) => report);
}
