import type { LocationSample } from "@/lib/contracts";

export function nearestLocation(
  sessionId: string,
  timestamp: string | null,
  receivedAt: string,
  locations: LocationSample[],
  limits = { gapMs: 5000, clockUncertaintyMs: 1000, maxAccuracyM: 50, maxClockDriftMs: 30000 },
) {
  if (!timestamp) return null;
  const recorded = Date.parse(timestamp);
  if (Math.abs(recorded - Date.parse(receivedAt)) > limits.maxClockDriftMs) return null;

  let closest: { sample: LocationSample; deltaMs: number; timeUncertaintyMs: number } | null = null;
  for (const sample of locations) {
    if (sample.sessionId !== sessionId || sample.accuracyM > limits.maxAccuracyM) continue;
    const deltaMs = Math.abs(Date.parse(sample.timestamp) - recorded);
    if (deltaMs + limits.clockUncertaintyMs > limits.gapMs) continue;
    if (!closest || deltaMs < closest.deltaMs || (deltaMs === closest.deltaMs && sample.accuracyM < closest.sample.accuracyM)) {
      closest = { sample, deltaMs, timeUncertaintyMs: limits.clockUncertaintyMs };
    }
  }
  return closest;
}
