#include "telemetry_client.h"
#include "config.h"
#include <HTTPClient.h>
#include <esp_system.h>
#include <memory>

void TelemetryClient::begin() {
  char bootId[17];
  snprintf(bootId, sizeof(bootId), "%08lx%08lx", static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()));
  bootId_ = bootId;
}
bool TelemetryClient::configured() const { return strlen(CIVIC_API_URL) && strlen(CIVIC_DEVICE_TOKEN); }

int TelemetryClient::request(const char* method, const String& path, const char* contentType, const uint8_t* payload, size_t length, String* response) {
  if (!configured()) return -1;
  const String url = String(CIVIC_API_URL) + path;
  HTTPClient http;
  // tls_/plain_ are kept alive on this object across every call (see telemetry_client.h): as
  // long as the underlying socket is still open and setReuse(true) below, HTTPClient skips the
  // connect and TLS handshake entirely and reuses it. Without that, every single request -
  // every heartbeat, every telemetry flush - paid a full handshake from scratch, which is why
  // publishing was bottlenecked to one round trip every few seconds instead of every ~1 s.
  if (url.startsWith("https://")) {
    if (!strlen(CIVIC_ROOT_CA)) {
      Serial.println("No CIVIC_ROOT_CA configured for an https:// CIVIC_API_URL.");
      return -1;
    }
    if (!tlsConfigured_) {
      tls_.setCACert(CIVIC_ROOT_CA);
      tls_.setHandshakeTimeout(Config::tlsHandshakeTimeoutS);
      tlsConfigured_ = true;
    }
    if (!http.begin(tls_, url)) {
      Serial.println("HTTPClient::begin failed (malformed CIVIC_API_URL?).");
      return -1;
    }
  } else if (!url.startsWith("http://")) {
    Serial.println("CIVIC_API_URL must start with http:// or https://.");
    return -1;
  } else if (!http.begin(plain_, url)) {
    Serial.println("HTTPClient::begin failed (malformed CIVIC_API_URL?).");
    return -1;
  }
  http.setReuse(true);
  http.setTimeout(Config::httpTimeoutMs);
  http.setConnectTimeout(Config::httpTimeoutMs);
  http.addHeader("Authorization", String("Bearer ") + CIVIC_DEVICE_TOKEN);
  if (contentType) http.addHeader("Content-Type", contentType);
  const int status = http.sendRequest(method, const_cast<uint8_t*>(payload), length);
  if (response && status == 200) *response = http.getString();
  http.end();
  if (status < 200 || status >= 300) Serial.printf("HTTP %s %s: %d\n", method, path.c_str(), status);
  return status;
}

int TelemetryClient::post(const char* path, const JsonDocument& document) {
  String json;
  serializeJson(document, json);
  return request("POST", path, "application/json", reinterpret_cast<const uint8_t*>(json.c_str()), json.length());
}
int TelemetryClient::registerDevice() {
  JsonDocument json;
  json["id"] = CIVIC_DEVICE_ID;
  json["name"] = "CivicScan ESP32-CAM";
  json["mode"] = "live";
  return post("/api/devices/register", json);
}
int TelemetryClient::heartbeat(uint64_t uptimeMs, bool distance, bool motion, bool camera) {
  JsonDocument json;
  json["deviceId"] = CIVIC_DEVICE_ID;
  json["uptimeMs"] = uptimeMs;
  auto capabilities = json["capabilities"].to<JsonObject>();
  capabilities["distance"] = distance;
  capabilities["motion"] = motion;
  capabilities["camera"] = camera;
  return post("/api/devices/heartbeat", json);
}
int TelemetryClient::getSession(JsonDocument& response) {
  String json;
  const int status = request("GET", String("/api/devices/active-session?deviceId=") + CIVIC_DEVICE_ID, nullptr, nullptr, 0, &json);
  return status == 200 && deserializeJson(response, json) ? -1 : status;
}
int TelemetryClient::send(const String& sessionId, const Reading* readings, size_t count) {
  JsonDocument json;
  json["schemaVersion"] = 1;
  json["deviceId"] = CIVIC_DEVICE_ID;
  json["sessionId"] = sessionId;
  json["bootId"] = bootId_;
  auto list = json["readings"].to<JsonArray>();
  const char* axes[] = { "x", "y", "z" };
  for (size_t i = 0; i < count; ++i) {
    const Reading& reading = readings[i];
    auto item = list.add<JsonObject>();
    item["sequence"] = reading.sequence;
    item["uptimeMs"] = reading.uptimeMs;
    if (reading.timestamp.length()) item["timestamp"] = reading.timestamp;
    else item["timestamp"] = nullptr;
    if (reading.distanceMm >= 0) item["distanceMm"] = reading.distanceMm;
    else item["distanceMm"] = nullptr;
    if (!reading.motion.available) {
      item["accelerationMps2"] = nullptr;
      item["angularVelocityRadS"] = nullptr;
      continue;
    }
    auto acceleration = item["accelerationMps2"].to<JsonObject>();
    auto rotation = item["angularVelocityRadS"].to<JsonObject>();
    for (size_t axis = 0; axis < 3; ++axis) {
      acceleration[axes[axis]] = reading.motion.accelerationMps2[axis];
      rotation[axes[axis]] = reading.motion.angularVelocityRadS[axis];
    }
  }
  return post("/api/telemetry", json);
}
int TelemetryClient::upload(const String& sessionId, const Reading& reading, const uint8_t* jpeg, size_t length) {
  if (length > Config::maxJpeg) return -1;
  const String boundary = String("civic-") + bootId_ + "-" + String(reading.sequence);
  String fields;
  fields.reserve(750);
  const auto field = [&](const char* name, const String& value) {
    fields += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n";
  };
  field("sessionId", sessionId);
  field("deviceId", CIVIC_DEVICE_ID);
  field("bootId", bootId_);
  char uptime[24];
  snprintf(uptime, sizeof(uptime), "%llu", static_cast<unsigned long long>(reading.uptimeMs));
  field("uptimeMs", uptime);
  field("sequence", String(reading.sequence));
  if (reading.timestamp.length()) field("timestamp", reading.timestamp);
  fields += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"image\"; filename=\"capture.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n";
  const String ending = "\r\n--" + boundary + "--\r\n";
  const size_t total = fields.length() + length + ending.length();
  std::unique_ptr<uint8_t[]> body(new (std::nothrow) uint8_t[total]);
  if (!body) return -1;
  memcpy(body.get(), fields.c_str(), fields.length());
  memcpy(body.get() + fields.length(), jpeg, length);
  memcpy(body.get() + fields.length() + length, ending.c_str(), ending.length());
  const String contentType = "multipart/form-data; boundary=" + boundary;
  return request("POST", "/api/captures", contentType.c_str(), body.get(), total);
}
