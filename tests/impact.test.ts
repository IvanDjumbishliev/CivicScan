import { describe, expect, it } from "vitest";
import type { Assumptions, InfrastructureReport } from "@/lib/contracts";
import { currentPriority, defaultPriorityConfig, demoAssumptions, emptyAssumptions, estimateImpact, explainPriority, highPriorityThreshold, rankByCurrentPriority, type PriorityConfig } from "@/lib/impact";

const priority = (assumptions: Partial<Assumptions>, level: Parameters<typeof estimateImpact>[1], config?: PriorityConfig) =>
  estimateImpact({ ...emptyAssumptions, ...assumptions }, level, config).priority;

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

describe("accessibility-weighted priority", () => {
  it("weights accessibility first and physical severity second, with time lost removed", () => {
    const { accessibility, severity, time, annualMinutesAtMaximum, safetyFloor } = defaultPriorityConfig;
    expect([accessibility, severity, time]).toEqual([0.53, 0.47, 0]);
    expect(accessibility + severity + time).toBeCloseTo(1);
    expect(annualMinutesAtMaximum).toBe(73000);
    expect(safetyFloor).toEqual({ score: highPriorityThreshold, minimumAccessibility: 0.5 });
    expect(highPriorityThreshold).toBe(70);
  });

  it("moves priority by 53 points between no and full accessibility impact", () => {
    expect(priority({ accessibility: 1 }, "moderate") - priority({ accessibility: 0 }, "moderate")).toBe(53);
  });

  it("keeps a busy road defect with low accessibility impact below high priority", () => {
    expect(priority({ peoplePerDay: 1000, delaySeconds: 60, accessibility: 0.3 }, "high")).toBe(51);
  });

  it("ranks a quiet accessibility hazard above a busy low-accessibility defect of the same severity", () => {
    expect(priority({ peoplePerDay: 50, delaySeconds: 10, accessibility: 1 }, "high"))
      .toBeGreaterThan(priority({ peoplePerDay: 1000, delaySeconds: 60, accessibility: 0.3 }, "high"));
  });

  it("ignores time lost (people per day x delay) entirely", () => {
    const busy = { peoplePerDay: 2920, delaySeconds: 60, daysPerYear: 250 };
    expect(priority(busy, "low")).toBe(priority({}, "low"));
    expect(explainPriority({ ...emptyAssumptions, ...busy }, "low").disruption.points).toBe(0);
  });

  it("stays within 0–100", () => {
    expect(priority({}, "low")).toBe(12);
    expect(priority({ peoplePerDay: 1e7, delaySeconds: 86400, daysPerYear: 366, accessibility: 1 }, "critical")).toBe(100);
  });
});

describe("critical safety minimum", () => {
  // With the default weights a critical barrier with accessibility >= 0.5 already scores >= 70, so the
  // floor mechanism is exercised with the former weights (which included time lost), where it still bites.
  const legacy: PriorityConfig = { ...defaultPriorityConfig, accessibility: 0.45, severity: 0.40, time: 0.15 };

  it("keeps critical barriers with accessibility impact of at least 0.5 at or above 70 by default", () => {
    expect(priority({ accessibility: 0.5 }, "critical")).toBe(74);
    expect(priority({ accessibility: 0.49 }, "critical")).toBe(73);
  });

  it("raises critical barriers with accessibility impact of at least 0.5 to 70", () => {
    expect(priority({ accessibility: 0.5 }, "critical", legacy)).toBe(70);
    expect(explainPriority({ ...emptyAssumptions, accessibility: 0.5 }, "critical", legacy).safetyFloorPoints).toBeGreaterThan(0);
  });

  it("does not apply just below the accessibility boundary", () => {
    expect(priority({ accessibility: 0.49 }, "critical", legacy)).toBe(62);
    expect(explainPriority({ ...emptyAssumptions, accessibility: 0.49 }, "critical", legacy).safetyFloorPoints).toBe(0);
  });

  it.each(["low", "moderate", "high"] as const)("does not apply to %s severity", (level) => {
    expect(explainPriority({ ...emptyAssumptions, accessibility: 1 }, level).safetyFloorPoints).toBe(0);
    expect(priority({ accessibility: 0.5 }, level)).toBeLessThan(highPriorityThreshold);
  });

  it("never lowers a score already above 70", () => {
    expect(priority({ accessibility: 1 }, "critical")).toBe(100);
    expect(explainPriority({ ...emptyAssumptions, accessibility: 1 }, "critical").safetyFloorPoints).toBe(0);
  });

  it("is off when a custom configuration omits it", () => {
    const withoutFloor: PriorityConfig = { ...legacy, safetyFloor: undefined };
    expect(priority({ accessibility: 0.5 }, "critical", withoutFloor)).toBe(63);
  });
});

describe("confidence stays separate from priority", () => {
  it("does not change priority when estimate confidence changes", () => {
    for (const level of ["low", "moderate", "high", "critical"] as const) {
      expect(priority({ ...demoAssumptions, confidence: 0 }, level)).toBe(priority({ ...demoAssumptions, confidence: 1 }, level));
    }
  });
});

describe("explainPriority", () => {
  const cases: [Partial<Assumptions>, Parameters<typeof estimateImpact>[1]][] = [];
  for (const level of ["low", "moderate", "high", "critical"] as const) {
    for (const accessibility of [0, 0.3, 0.49, 0.5, 0.6, 1]) {
      for (const peoplePerDay of [0, 90, 200, 1000, 1e6]) cases.push([{ accessibility, peoplePerDay, delaySeconds: 17 }, level]);
    }
  }

  it("returns whole-point parts that add up exactly to the estimated priority", () => {
    for (const [assumptions, level] of cases) {
      const full = { ...emptyAssumptions, ...assumptions };
      const result = explainPriority(full, level);
      const parts = [result.accessibility, result.severity, result.disruption];
      expect(parts.reduce((total, part) => total + part.points, 0) + result.safetyFloorPoints).toBe(result.priority);
      expect(result.priority).toBe(estimateImpact(full, level).priority);
      for (const part of parts) {
        expect(Number.isInteger(part.points)).toBe(true);
        expect(Math.abs(part.points - part.exactPoints)).toBeLessThan(1);
      }
    }
  });

  it("reports inputs and normalized weights for each factor", () => {
    const result = explainPriority(demoAssumptions, "moderate");
    expect(result.accessibility).toMatchObject({ input: 0.6, weight: 0.53 });
    expect(result.severity).toMatchObject({ input: 0.5, weight: 0.47 });
    expect(result.disruption).toMatchObject({ weight: 0, points: 0 });
    expect(result.priority).toBe(55);
  });
});

describe("invalid priority configuration", () => {
  it.each<[string, PriorityConfig]>([
    ["a negative weight", { ...defaultPriorityConfig, accessibility: -0.1 }],
    ["a non-finite weight", { ...defaultPriorityConfig, severity: Number.NaN }],
    ["all-zero weights", { ...defaultPriorityConfig, accessibility: 0, severity: 0, time: 0 }],
    ["zero saturation", { ...defaultPriorityConfig, annualMinutesAtMaximum: 0 }],
    ["a safety minimum above 100", { ...defaultPriorityConfig, safetyFloor: { score: 101, minimumAccessibility: 0.5 } }],
    ["a safety accessibility threshold above 1", { ...defaultPriorityConfig, safetyFloor: { score: 70, minimumAccessibility: 1.5 } }],
  ])("throws a RangeError for %s", (_name, config) => {
    expect(() => explainPriority(demoAssumptions, "moderate", config)).toThrow(RangeError);
    expect(() => estimateImpact(demoAssumptions, "moderate", config)).toThrow(RangeError);
  });
});

describe("current priority for stored reports", () => {
  const level = (value: InfrastructureReport["severity"]["level"]) => ({ level: value, confidence: 0.6, explanation: "Synthetic." });
  const stored = (assumptions: Assumptions, severity: InfrastructureReport["severity"]["level"], priority: number) =>
    ({ id: `${severity}-${priority}`, assumptions, severity: level(severity), impact: { ...estimateImpact(assumptions, severity), priority } });

  it("recomputes priority from assumptions and severity, ignoring a stale stored score", () => {
    const value = stored(demoAssumptions, "high", 1);
    expect(currentPriority(value)).toBe(explainPriority(demoAssumptions, "high").priority);
    expect(currentPriority(value)).not.toBe(1);
  });

  it("ranks by current priority, highest first, without changing the reports", () => {
    const quietHazard = stored({ ...demoAssumptions, accessibility: 1 }, "critical", 10);
    const busyDefect = stored({ ...demoAssumptions, accessibility: 0 }, "low", 99);
    const middle = stored(demoAssumptions, "moderate", 50);
    const input = [busyDefect, middle, quietHazard];
    const ranked = rankByCurrentPriority(input);
    expect(ranked.map(({ id }) => id)).toEqual([quietHazard.id, middle.id, busyDefect.id]);
    expect(input.map(({ id }) => id)).toEqual([busyDefect.id, middle.id, quietHazard.id]);
    expect(busyDefect.impact.priority).toBe(99);
  });

  it("keeps the original order for equal current priority", () => {
    const first = stored(demoAssumptions, "moderate", 1);
    const second = stored(demoAssumptions, "moderate", 2);
    expect(rankByCurrentPriority([second, first])).toEqual([second, first]);
  });
});
