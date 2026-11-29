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

it("checks every photo in arrival order and reports anything dropped past the cap", async () => {
  const { fifoQueue } = await import("@/lib/validation/auto-check");
  const started: string[] = [];
  const dropped: string[] = [];
  const finish: Array<() => void> = [];
  const queue = fifoQueue((item) => new Promise<void>((resolve) => { started.push(item); finish.push(resolve); }), undefined, { maxWaiting: 2, onDrop: (item) => dropped.push(item) });
  queue.push("a");
  queue.push("b");
  queue.push("c");
  expect(queue.push("d")).toBe(2);
  expect(dropped).toEqual(["b"]);
  for (let i = 0; i < 3; i++) { finish.shift()!(); await new Promise((resolve) => setTimeout(resolve, 0)); }
  expect(started).toEqual(["a", "c", "d"]);
});

it("skips a photo nearly identical to the last checked one, but rechecks after 30 s or on a real change", async () => {
  const { photoFingerprint, similarityGate, hammingDistance } = await import("@/lib/validation/auto-check");
  const { default: sharp } = await import("sharp");
  const image = async (dark: "left" | "right") => {
    const width = 64, height = 48, data = Buffer.alloc(width * height * 3, 200);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if ((dark === "left") === (x < 32)) data.fill(20, (y * width + x) * 3, (y * width + x) * 3 + 3);
    return new Uint8Array(await sharp(data, { raw: { width, height, channels: 3 } }).jpeg().toBuffer());
  };
  const left = await photoFingerprint(await image("left"));
  const right = await photoFingerprint(await image("right"));
  expect(hammingDistance(left, left)).toBe(0);
  expect(hammingDistance(left, right)).toBeGreaterThan(5);
  const gate = similarityGate();
  expect(gate.decide("s1", "p1", left, 0).check).toBe(true);
  expect(gate.decide("s1", "p2", left, 3000)).toEqual({ check: false, distance: 0, sameAs: "p1" });
  expect(gate.decide("s1", "p3", right, 6000).check).toBe(true);
  expect(gate.decide("s1", "p4", right, 6000 + 30000).check).toBe(true);
  expect(gate.decide("s2", "p5", right, 0).check).toBe(true);
});
