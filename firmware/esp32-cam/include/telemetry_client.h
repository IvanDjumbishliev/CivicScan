#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include "motion.h"

struct Reading {
  uint32_t sequence = 0;
  uint64_t uptimeMs = 0;
  int distanceMm = -1;
  String timestamp;
  MotionSample motion;
};

class TelemetryClient {
 public:
  void begin();
  bool configured() const;
  int registerDevice();
  int heartbeat(uint64_t uptimeMs, bool distance, bool motion, bool camera);
  int getSession(JsonDocument& response);
  int getAlert(JsonDocument& response);
  int send(const String& sessionId, const Reading* readings, size_t count);
  int upload(const String& sessionId, const Reading& reading, const uint8_t* jpeg, size_t length);
 private:
  String bootId_;
  // Kept alive across calls, instead of a fresh connection and full TLS handshake per request:
  // a handshake alone over the real internet commonly costs well over a second on this chip.
  // HTTPClient must be persistent too, not just tls_/plain_: its destructor unconditionally
  // calls _client->stop(), with no check for reuse at all, so a local, call-scoped HTTPClient
  // (as this used to be) closes the connection anyway the moment it goes out of scope, no
  // matter what setReuse()/end() decided.
  WiFiClient plain_;
  WiFiClientSecure tls_;
  HTTPClient http_;
  bool tlsConfigured_ = false;
  int request(const char* method, const String& path, const char* contentType, const uint8_t* payload, size_t length, String* response = nullptr);
  int post(const char* path, const JsonDocument& document);
};
