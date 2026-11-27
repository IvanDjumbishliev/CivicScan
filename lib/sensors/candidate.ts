import type { SensorReading } from "@/lib/contracts";

export function detectCandidate(
  reading: SensorReading,
  history: { reading: SensorReading; candidate: boolean }[],
  config = { baselineSamples: 8, minimumSamples: 5, deviationMm: 45, cooldownMs: 3000, maxRotationRadS: 2, maxAccelerationDeviation: 5 },
) {
  if (reading.distanceMm === null) return false;
  const prior = history.filter(({ reading: sample }) => sample.uptimeMs <= reading.uptimeMs);
  if (prior.some(({ reading: sample, candidate }) => candidate && reading.uptimeMs - sample.uptimeMs < config.cooldownMs)) return false;

  const rotation = reading.angularVelocityRadS;
  const acceleration = reading.accelerationMps2;
  if (rotation && Math.hypot(rotation.x, rotation.y, rotation.z) > config.maxRotationRadS) return false;
  if (acceleration && Math.abs(Math.hypot(acceleration.x, acceleration.y, acceleration.z) - 9.81) > config.maxAccelerationDeviation) return false;

  const baseline = prior.flatMap(({ reading: sample, candidate }) => candidate || sample.distanceMm === null ? [] : [sample.distanceMm])
    .slice(0, config.baselineSamples).sort((a, b) => a - b);
  if (baseline.length < config.minimumSamples) return false;
  const low = baseline[Math.floor((baseline.length - 1) / 2)];
  const high = baseline[Math.floor(baseline.length / 2)];
  return Math.abs(reading.distanceMm - (low + high) / 2) >= config.deviationMm;
}
