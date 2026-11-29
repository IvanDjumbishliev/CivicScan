#include "camera.h"
#include "config.h"
#include "distance.h"
#include "proximity_buzzer.h"
#include "proximity_task.h"
#include "session_manager.h"
#include "telemetry_client.h"
#include "wifi_manager.h"
#include <esp_timer.h>

namespace {
Camera camera;
DistanceSensor distance;
ProximityTask proximity;
WifiManager wifi;
TelemetryClient client;
SessionManager session;
bool distanceReady, cameraReady, registered;
uint32_t lastSample, lastFlush, lastPoll, lastHeartbeat, sequence, lastPhotoAt;
uint32_t lastReport, published, lastAlertPoll, lastAlertAt;
Reading readings[Config::bufferSize];
size_t buffered;

uint64_t uptimeMs() { return esp_timer_get_time() / 1000; }
bool ok(int code) { return code >= 200 && code < 300; }

// A photo every Config::candidateCooldownMs, regardless of whether distance changed. Previously
// this only fired on a distance deviation from a rolling baseline; that baseline/deviation logic
// is gone now that every cooldown window takes a photo unconditionally.
bool dueForPhoto(uint32_t now) {
  if (lastPhotoAt && now - lastPhotoAt < Config::candidateCooldownMs) return false;
  lastPhotoAt = now;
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
      lastPhotoAt = 0;  // let a new session take a photo right away, not wait out an old cooldown
      lastAlertAt = 0;  // a new session starts with no stale alert carried over from the last one
    }
  }
  if (registered && session.active(now) && now - lastAlertPoll >= Config::alertPollMs) {
    lastAlertPoll = now;
    JsonDocument alert;
    if (client.getAlert(alert) == 200 && alert["hole"] | false) lastAlertAt = now;
  }
  proximity.setAlert(lastAlertAt && now - lastAlertAt < Config::alertHoldMs);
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
    if (dueForPhoto(now) && registered && cameraReady && session.cameraAllowed) {
      // Split out so a slow upload (network/server) and a slow capture (camera/resolution) show
      // up as two different numbers instead of one combined guess.
      const uint32_t captureStart = millis();
      camera_fb_t* frame = camera.capture(reading.uptimeMs);
      const uint32_t captureMs = millis() - captureStart;
      if (frame) {
        reading.uptimeMs = Camera::frameUptimeMs(*frame);
        const uint64_t current = uptimeMs();
        reading.timestamp = current >= reading.uptimeMs ? wifi.utcTimestamp(current - reading.uptimeMs) : String();
        flush();
        const uint32_t uploadStart = millis();
        const int status = client.upload(session.id, reading, frame->buf, frame->len);
        const uint32_t uploadMs = millis() - uploadStart;
        Serial.printf("Photo upload: %d (%ux%u, %u bytes, limit %u) - capture %u ms, upload %u ms\n", status,
                      static_cast<unsigned>(frame->width), static_cast<unsigned>(frame->height),
                      static_cast<unsigned>(frame->len), static_cast<unsigned>(Config::maxJpeg), captureMs, uploadMs);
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
