import { expect, it } from "vitest";
import { assumptions, locationSample, telemetryBatch } from "@/lib/contracts";
import { nearestLocation } from "@/lib/synchronization";
import { detectCandidate } from "@/lib/sensors/candidate";
import { syntheticReading } from "@/lib/sensors/simulator";

const timestamp = "2026-11-28T10:00:00.000Z";
const reading = syntheticReading(1, 0, timestamp);
const batch = { deviceId: "civicscan-test", sessionId: "session-001", schemaVersion: 1, readings: [reading] };
const location = { sessionId: batch.sessionId, timestamp, latitude: 42.5048, longitude: 27.4626, accuracyM: 8 };

it("validates bounds, nulls and ordered sequences", () => {
  expect(telemetryBatch.parse(batch).readings[0]).toEqual(reading);
  expect(telemetryBatch.safeParse({ ...batch, readings: [{ ...reading, distanceMm: null, timestamp: null }] }).success).toBe(true);
  expect(telemetryBatch.safeParse({ ...batch, readings: [reading, reading] }).success).toBe(false);
  expect(telemetryBatch.safeParse({ ...batch, readings: [{ ...reading, distanceMm: -1 }] }).success).toBe(false);
  expect(locationSample.safeParse({ ...location, latitude: 91 }).success).toBe(false);
  expect(assumptions.safeParse({ peoplePerDay: 200, delaySeconds: 30, daysPerYear: 367, accessibility: 1, confidence: 1 }).success).toBe(false);
});

it("matches only accurate nearby fixes in the same session with a plausible clock", () => {
  const outside = { ...location, timestamp: "2026-11-28T10:00:04.500Z" };
  expect(nearestLocation(batch.sessionId, timestamp, timestamp, [{ ...location, sessionId: "other" }, { ...location, accuracyM: 90 }, outside])).toBeNull();
  expect(nearestLocation(batch.sessionId, null, timestamp, [location])).toBeNull();
  expect(nearestLocation(batch.sessionId, timestamp, "2026-11-28T10:01:00.000Z", [location])).toBeNull();
  expect(nearestLocation(batch.sessionId, timestamp, timestamp, [{ ...location, accuracyM: 20 }, location])).toEqual({ sample: location, deltaMs: 0, timeUncertaintyMs: 1000 });
});

it("requires a baseline and respects motion and the candidate cooldown", () => {
  const history = Array.from({ length: 8 }, (_, index) => ({ candidate: false, reading: syntheticReading(index + 1, index * 100, timestamp) })).reverse();
  const spike = syntheticReading(13, 1200, timestamp);
  expect(detectCandidate(spike, [])).toBe(false);
  expect(detectCandidate(spike, history)).toBe(true);
  expect(detectCandidate({ ...spike, angularVelocityRadS: { x: 4, y: 0, z: 0 } }, history)).toBe(false);
  expect(detectCandidate({ ...spike, uptimeMs: 1500 }, [{ candidate: true, reading: spike }, ...history])).toBe(false);
});

it("preserves the photo and GPS times when a late fix is outside the matching window", () => {
  const within = { ...location, timestamp: "2026-11-28T10:00:04.000Z" };
  const late = { ...location, timestamp: "2026-11-28T10:00:04.001Z" };
  const received = "2026-11-28T10:00:08.000Z";
  expect(nearestLocation(batch.sessionId, timestamp, received, [within])?.sample.timestamp).toBe(within.timestamp);
  expect(nearestLocation(batch.sessionId, timestamp, received, [late])).toBeNull();
});
