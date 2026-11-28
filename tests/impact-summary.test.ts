import { describe, expect, it } from "vitest";
import type { InfrastructureReport } from "@/lib/contracts";
import { currentPriority, demoAssumptions, estimateImpact, highPriorityThreshold, summarizeReports } from "@/lib/impact";

type Report = Pick<InfrastructureReport, "status" | "impact" | "assumptions" | "severity">;
type Level = InfrastructureReport["severity"]["level"];

// demoAssumptions yields 36,500 person-minutes per year (608.33 person-hours).
const report = (status: Report["status"], level: Level = "moderate", assumptions = demoAssumptions): Report =>
  ({ status, assumptions, severity: { level, confidence: 0.6, explanation: "Synthetic." }, impact: estimateImpact(assumptions, level) });
/** A report whose stored score came from an earlier formula. */
const withStoredPriority = (value: Report, priority: number): Report => ({ ...value, impact: { ...value.impact, priority } });
const hours = estimateImpact(demoAssumptions, "moderate").annual.personHours;
// Critical severity with accessibility 0.5 and demo traffic scores exactly the threshold (22.5 + 40 + 7.5).
const atThreshold = { ...demoAssumptions, accessibility: 0.5 };

describe("dashboard report summary", () => {
  it("returns zeros for empty data", () => {
    expect(summarizeReports([])).toEqual({ total: 0, open: 0, resolved: 0, highPriorityOpen: 0, criticalOpen: 0, openAnnualPersonHours: 0 });
  });

  it("counts pending and reviewed reports as open", () => {
    const summary = summarizeReports([report("pending"), report("reviewed")]);
    expect(summary).toMatchObject({ total: 2, open: 2, resolved: 0 });
    expect(summary.openAnnualPersonHours).toBeCloseTo(hours * 2);
  });

  it("excludes resolved reports from every active-problem metric", () => {
    const summary = summarizeReports([report("resolved", "critical"), withStoredPriority(report("resolved", "critical"), 100)]);
    expect(summary).toEqual({ total: 2, open: 0, resolved: 2, highPriorityOpen: 0, criticalOpen: 0, openAnnualPersonHours: 0 });
  });

  it("keeps time lost and high-priority counts consistent for mixed data", () => {
    const high = report("pending", "critical", atThreshold);
    const below = report("reviewed");
    expect(currentPriority(high)).toBe(highPriorityThreshold);
    expect(currentPriority(below)).toBeLessThan(highPriorityThreshold);
    const summary = summarizeReports([high, below, report("resolved", "critical"), report("resolved")]);
    expect(summary).toMatchObject({ total: 4, open: 2, resolved: 2, highPriorityOpen: 1 });
    expect(summary.openAnnualPersonHours).toBeCloseTo(hours * 2);
  });

  it("counts critical open barriers and ignores resolved critical ones", () => {
    expect(summarizeReports([report("pending", "critical"), report("reviewed", "critical"), report("resolved", "critical"), report("pending", "high")]).criticalOpen).toBe(2);
  });

  it("counts high priority by the current formula, not stored scores from an earlier formula", () => {
    // A stale high score no longer counts, and a stale low score that now qualifies does.
    expect(summarizeReports([withStoredPriority(report("pending"), 95)]).highPriorityOpen).toBe(0);
    expect(summarizeReports([withStoredPriority(report("reviewed", "critical", atThreshold), 40)]).highPriorityOpen).toBe(1);
  });
});
