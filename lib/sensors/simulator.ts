import type { LocationSample, SensorReading } from "@/lib/contracts";

export function syntheticLocation(sessionId: string, timestamp: string, step: number): LocationSample {
  return { sessionId, timestamp, latitude: 42.5036 + Math.min(step, 200) * 0.000013, longitude: 27.4758 - Math.min(step, 200) * 0.000012, accuracyM: 8 };
}

export function syntheticReading(sequence: number, uptimeMs: number, timestamp: string): SensorReading {
  return {
    sequence, uptimeMs, timestamp, distanceMm: sequence % 60 === 13 ? 254 : 184 + sequence % 7,
    accelerationMps2: { x: 0.1, y: 0.04, z: 9.8 }, angularVelocityRadS: { x: 0.04, y: 0, z: 0.02 },
  };
}
