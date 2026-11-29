import { expect, it } from "vitest";
import { latestOnlyQueue } from "@/lib/validation/auto-check";
import { nearbyReport, sameBarrierMs } from "@/lib/analysis/fusion";
import type { InfrastructureReport } from "@/lib/contracts";

it("checks one photo at a time and only the newest one that arrived meanwhile", async () => {
  const started: string[] = [];
  const finish: Array<() => void> = [];
  const queue = latestOnlyQueue((item) => new Promise<void>((resolve) => { started.push(item); finish.push(resolve); }));
  queue.push("a");
  queue.push("b");
  queue.push("c");
  expect(started).toEqual(["a"]);
  finish.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(started).toEqual(["a", "c"]);
  finish.shift()!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(started).toEqual(["a", "c"]);
});

it("keeps going after a failed check", async () => {
  const seen: string[] = [];
  const errors: string[] = [];
  const queue = latestOnlyQueue(async (item) => { seen.push(item); if (item === "bad") throw new Error("boom"); }, (item) => errors.push(item));
  queue.push("bad");
  await new Promise((resolve) => setTimeout(resolve, 0));
  queue.push("good");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(seen).toEqual(["bad", "good"]);
  expect(errors).toEqual(["bad"]);
});

it("treats repeated photos of one barrier in one scan as the same report", () => {
  const base = { mode: "live", category: "accessibility-obstacle", sessionId: "s1", captureId: "c1", location: null, status: "pending", createdAt: "2026-11-29T10:00:00.000Z" } as InfrastructureReport;
  const next = (changes: Partial<InfrastructureReport>) => ({ ...base, captureId: "c2", ...changes }) as InfrastructureReport;
  expect(nearbyReport(next({ createdAt: "2026-11-29T10:00:20.000Z" }), [base])).toBe(base);
  expect(nearbyReport(next({ createdAt: new Date(Date.parse(base.createdAt) + sameBarrierMs + 1).toISOString() }), [base])).toBeUndefined();
  expect(nearbyReport(next({ category: "pothole" }), [base])).toBeUndefined();
  expect(nearbyReport(next({ sessionId: "s2" }), [base])).toBeUndefined();
});
