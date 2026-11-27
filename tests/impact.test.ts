import { describe, expect, it } from "vitest";
import { demoAssumptions, emptyAssumptions, estimateImpact } from "@/lib/impact";

describe("human impact", () => {
  it("calculates and converts cumulative delay", () => {
    const impact = estimateImpact(demoAssumptions, "moderate");
    expect(impact.daily.personMinutes).toBe(100);
    expect(impact.annual.personMinutes).toBe(36500);
    expect(impact.annual.personHours).toBeCloseTo(608.3333);
    expect(impact.annual.personDays).toBeCloseTo(25.3472);
    expect(impact.annual.personYears).toBeCloseTo(0.069444);
  });

  it("keeps physical severity independent of time and normalizes priority", () => {
    const inputs = { ...demoAssumptions, peoplePerDay: 1000000, accessibility: 1 };
    expect(estimateImpact(emptyAssumptions, "critical").annual.personMinutes).toBe(0);
    expect(estimateImpact(inputs, "critical").priority).toBe(100);
    expect(estimateImpact(inputs, "low", { severity: 0, time: 1, accessibility: 0, annualMinutesAtMaximum: 10 }).priority).toBe(100);
    expect(() => estimateImpact(inputs, "low", { severity: 0, time: 0, accessibility: 0, annualMinutesAtMaximum: 10 })).toThrow(RangeError);
  });
});
