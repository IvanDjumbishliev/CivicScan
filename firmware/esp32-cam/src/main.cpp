#include "camera.h"
#include "config.h"
#include "distance.h"
#include "proximity_buzzer.h"
#include "proximity_task.h"
#include "session_manager.h"
#include "telemetry_client.h"
#include "wifi_manager.h"
#include <algorithm>
#include <esp_timer.h>

namespace {
Camera camera;
DistanceSensor distance;
ProximityTask proximity;
WifiManager wifi;
TelemetryClient client;
SessionManager session;
bool distanceReady, cameraReady, registered;
uint32_t lastSample, lastFlush, lastPoll, lastHeartbeat, sequence, lastCandidate;
uint32_t lastReport, published;
Reading readings[Config::bufferSize];
size_t buffered;
int baseline[8];
size_t baselineCount, baselineNext;

uint64_t uptimeMs() { return esp_timer_get_time() / 1000; }
bool ok(int code) { return code >= 200 && code < 300; }

bool candidate(int value, uint32_t now) {
  if (value < 0) return false;
  bool deviation = false;
  if (baselineCount >= 5) {
    int sorted[8];
    std::copy_n(baseline, baselineCount, sorted);
    std::sort(sorted, sorted + baselineCount);
    const int median = (sorted[(baselineCount - 1) / 2] + sorted[baselineCount / 2]) / 2;
    deviation = abs(value - median) >= Config::candidateDeviationMm;
  }
  if (!deviation) {
    baseline[baselineNext++ % 8] = value;
    baselineCount = std::min(baselineCount + 1, size_t(8));
    return false;
  }
  if (lastCandidate && now - lastCandidate < Config::candidateCooldownMs) return false;
  lastCandidate = now;
  return true;
}

void flush() {
  if (!buffered) return;
  const size_t count = std::min(buffered, Config::batchSize);
  const int status = client.send(session.id, readings, count);
  if (!ok(status)) return;
  published += count;
  if (millis() - lastReport >= 5000) {
    lastReport = millis();
    const Reading& last = readings[count - 1];
    Serial.printf("Published %u readings; latest distance %d mm\n", static_cast<unsigned>(published), last.distanceMm);
  }
  for (size_t i = count; i < buffered; ++i) readings[i - count] = std::move(readings[i]);
  buffered -= count;
}
}

void setup() {
  ProximityBuzzer::silenceAtBoot();
  Serial.begin(115200);
  Serial.println("CivicScan firmware built " __DATE__ " " __TIME__);
  client.begin();
  // Announce each step and flush, so the last line before a reset shows where it happened.
  Serial.println("Starting camera...");
  Serial.flush();
  cameraReady = camera.begin();
  Serial.println("Camera step done. Starting distance sensor...");
  Serial.flush();
  distanceReady = distance.begin();
  Serial.printf("Camera %s, distance %s\n", cameraReady ? "ready" : "unavailable",
                distanceReady ? "ready" : "unavailable");
  if (!proximity.start(distance)) {
    distanceReady = false;
    Serial.println("Could not start the distance and buzzer task.");
  }
  if (!client.configured()) Serial.println("Provision include/secrets.h to enable live ingestion.");
  Serial.println("Starting Wi-Fi...");
  Serial.flush();
  wifi.begin();
  Serial.println("Setup done.");
}

void loop() {
  const uint32_t now = millis();
  const bool online = wifi.tick(now) && client.configured();
  if (!online) registered = false;
  if (online && now - lastHeartbeat >= Config::heartbeatMs) {
    lastHeartbeat = now;
    if (!registered) registered = ok(client.registerDevice());
    if (registered && client.heartbeat(uptimeMs(), distanceReady, false /* no motion sensor */, cameraReady) == 404) registered = false;
  }
  if (registered && now - lastPoll >= Config::sessionPollMs) {
    lastPoll = now;
    if (session.poll(client, now)) {
      buffered = 0;
      baselineCount = baselineNext = lastCandidate = 0;
    }
  }
  if (session.active(now) && now - lastSample >= Config::sampleMs) {
    lastSample = now;
    Reading reading;
    reading.sequence = ++sequence;
    reading.uptimeMs = uptimeMs();
    reading.timestamp = wifi.utcTimestamp();
    reading.distanceMm = proximity.latestMm();
    if (buffered == Config::bufferSize) {
      for (size_t i = 1; i < buffered; ++i) readings[i - 1] = std::move(readings[i]);
      buffered--;
      Serial.println("Telemetry buffer full; dropped oldest reading.");
    }
    readings[buffered++] = reading;
    const bool deviation = candidate(reading.distanceMm, now);
    if (deviation && registered && cameraReady && session.cameraAllowed) {
      camera_fb_t* frame = camera.capture(reading.uptimeMs);
      if (frame) {
        reading.uptimeMs = Camera::frameUptimeMs(*frame);
        const uint64_t current = uptimeMs();
        reading.timestamp = current >= reading.uptimeMs ? wifi.utcTimestamp(current - reading.uptimeMs) : String();
        flush();
        const int status = client.upload(session.id, reading, frame->buf, frame->len);
        Serial.printf("Candidate JPEG upload: %d (%ux%u, %u bytes, limit %u)\n", status, static_cast<unsigned>(frame->width),
                      static_cast<unsigned>(frame->height), static_cast<unsigned>(frame->len),
                      static_cast<unsigned>(Config::maxJpeg));
        camera.release(frame);
      }
    }
  }
  if (registered && session.active(now) && now - lastFlush >= Config::flushMs) {
    lastFlush = now;
    flush();
  }
  delay(5);
}
