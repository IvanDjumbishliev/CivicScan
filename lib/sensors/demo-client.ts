import { analyzeResponse, locationResponse, registerResponse, telemetryResponse, type ScanSession } from "@/lib/contracts";
import { api, body, uploadJpeg } from "@/lib/contracts/client";
import { syntheticLocation, syntheticReading } from "./simulator";

export function randomDemoId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function demoClient(base: string, deviceId: string, bootId = randomDemoId()) {
  let sequence = 0;
  const started = Date.now();
  const capabilities = { distance: true, motion: true, camera: true };
  return {
    register: () => api(`${base}/api/devices/register`, registerResponse, body({ id: deviceId, name: "CivicScan simulator", mode: "demo" })),
    heartbeat: () => api(`${base}/api/devices/heartbeat`, registerResponse, body({ deviceId, uptimeMs: Date.now() - started, capabilities })),
    async tick(session: ScanSession) {
      const time = Date.now();
      const timestamp = new Date(time).toISOString();
      await api(`${base}/api/locations`, locationResponse, body(syntheticLocation(session.id, timestamp, sequence)));
      const readings = Array.from({ length: 10 }, (_, i) => {
        const sampleTime = Math.max(started, time - (9 - i) * 100);
        return syntheticReading(++sequence, sampleTime - started, new Date(sampleTime).toISOString());
      });
      const telemetry = await api(`${base}/api/telemetry`, telemetryResponse, body({
        schemaVersion: 1, deviceId, bootId, sessionId: session.id, readings,
      }));
      const candidate = readings.find((reading) => reading.sequence % 60 === 13);
      if (!candidate || telemetry.accepted === 0) return { telemetry, capture: null, analysis: null };
      const fixture = await fetch(`${base}/demo-evidence.jpg`);
      if (!fixture.ok) throw new Error("Demo evidence fixture could not be loaded");
      const capture = await uploadJpeg(base, session.id, await fixture.blob(), candidate.timestamp!, {
        id: deviceId, bootId, sequence: candidate.sequence, uptimeMs: candidate.uptimeMs,
      });
      const analysis = await api(`${base}/api/analyze`, analyzeResponse, body({ captureId: capture.id }));
      return { telemetry, capture, analysis };
    },
  };
}
