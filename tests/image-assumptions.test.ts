import { expect, it } from "vitest";
import { category } from "@/lib/contracts";
import { categoryAccessibility, estimateImpact, imageAssumptions } from "@/lib/impact";

it("gives photo reports a rubric-based accessibility default without inventing footfall", () => {
  for (const value of category.options) {
    const assumptions = imageAssumptions(value);
    expect(assumptions.accessibility).toBe(categoryAccessibility[value]);
    expect(assumptions).toMatchObject({ peoplePerDay: 0, delaySeconds: 0, confidence: 0.25 });
  }
});

it("ranks a high-severity hole well above severity alone", () => {
  expect(estimateImpact(imageAssumptions("pothole"), "high").priority).toBe(75);
  expect(estimateImpact(imageAssumptions("damaged-sidewalk"), "moderate").priority).toBe(63);
});
