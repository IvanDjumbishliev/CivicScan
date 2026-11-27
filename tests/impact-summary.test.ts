import { describe, expect, it } from "vitest";
import type { InfrastructureReport } from "@/lib/contracts";
import { demoAssumptions, estimateImpact, highPriorityThreshold, summarizeReports } from "@/lib/impact";

type Report = Pick<InfrastructureReport, "status" | "impact">;

// demoAssumptions yields 36,500 person-minutes per year (608.33 person-hours).
const report = (status: Report["status"], severity: InfrastructureReport["severity"]["level"] = "moderate"): Report =>
  ({ status, impact: estimateImpact(demoAssumptions, severity) });
const withPriority = (status: Report["status"], priority: number): Report =>
  ({ status, impact: { ...estimateImpact(demoAssumptions, "low"), priority } });
const hours = estimateImpact(demoAssumptions, "moderate").annual.personHours;

describe("dashboard report summary", () => {
  it("returns zeros for empty data", () => {
    expect(summarizeReports([])).toEqual({ total: 0, open: 0, resolved: 0, highPriorityOpen: 0, openAnnualPersonHours: 0 });
  });

  it("counts pending and reviewed reports as open", () => {
    const summary = summarizeReports([report("pending"), report("reviewed")]);
    expect(summary).toMatchObject({ total: 2, open: 2, resolved: 0 });
    expect(summary.openAnnualPersonHours).toBeCloseTo(hours * 2);
  });

  it("excludes resolved reports from every active-problem metric", () => {
    const summary = summarizeReports([report("resolved", "critical"), withPriority("resolved", 100)]);
    expect(summary).toEqual({ total: 2, open: 0, resolved: 2, highPriorityOpen: 0, openAnnualPersonHours: 0 });
  });

  it("keeps time lost and high-priority counts consistent for mixed data", () => {
    const summary = summarizeReports([
      withPriority("pending", highPriorityThreshold),
      withPriority("reviewed", highPriorityThreshold - 1),
      withPriority("resolved", 95),
      report("resolved"),
    ]);
    expect(summary).toMatchObject({ total: 4, open: 2, resolved: 2, highPriorityOpen: 1 });
    expect(summary.openAnnualPersonHours).toBeCloseTo(hours * 2);
  });
});
