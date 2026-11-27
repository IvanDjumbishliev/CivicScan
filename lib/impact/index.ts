import type { Assumptions, ImpactEstimate, SeverityAssessment } from "@/lib/contracts";

export { highPriorityThreshold, isOpen, summarizeReports, type ReportSummary } from "./summary";

export const emptyAssumptions: Assumptions = { peoplePerDay: 0, delaySeconds: 0, daysPerYear: 365, accessibility: 0, confidence: 0 };
export const demoAssumptions: Assumptions = { peoplePerDay: 200, delaySeconds: 30, daysPerYear: 365, accessibility: 0.6, confidence: 0.5 };
const severityValues = { low: 0.25, moderate: 0.5, high: 0.75, critical: 1 };

function units(personMinutes: number) {
  return { personMinutes, personHours: personMinutes / 60, personDays: personMinutes / 1440, personYears: personMinutes / 525600 };
}

export function estimateImpact(
  assumptions: Assumptions,
  severity: SeverityAssessment["level"],
  config = { severity: 0.45, time: 0.35, accessibility: 0.20, annualMinutesAtMaximum: 73000 },
): ImpactEstimate {
  const daily = assumptions.peoplePerDay * assumptions.delaySeconds / 60;
  const annual = daily * assumptions.daysPerYear;
  const totalWeight = config.severity + config.time + config.accessibility;
  if (totalWeight <= 0 || config.annualMinutesAtMaximum <= 0 || Object.values(config).some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError("Priority weights and annual time normalization must be valid");
  }
  const weighted = severityValues[severity] * config.severity
    + Math.min(1, annual / config.annualMinutesAtMaximum) * config.time
    + assumptions.accessibility * config.accessibility;
  return { assumptions, daily: units(daily), annual: units(annual), priority: Math.min(100, Math.round(weighted / totalWeight * 100)) };
}
