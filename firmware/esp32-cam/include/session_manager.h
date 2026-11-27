#pragma once
#include "telemetry_client.h"

class SessionManager {
 public:
  bool poll(TelemetryClient& client, uint32_t now);
  bool active(uint32_t now) const { return id.length() && now - lastConfirmed_ <= 8500; }
  String id;
  bool cameraAllowed = false;
 private:
  uint32_t lastConfirmed_ = 0;
};
