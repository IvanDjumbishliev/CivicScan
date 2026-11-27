#include "session_manager.h"

bool SessionManager::poll(TelemetryClient& client, uint32_t now) {
  JsonDocument response;
  if (client.getSession(response) != 200 || !response.is<JsonObject>()) return false;
  const JsonVariantConst state = response["session"];
  if (!state.isNull() && !state["id"].is<const char*>()) return false;
  const String next = state["id"] | "";
  const bool changed = next != id;
  id = next;
  cameraAllowed = state["cameraAllowed"] | false;
  lastConfirmed_ = now;
  if (changed) Serial.printf("Session: %s\n", id.length() ? id.c_str() : "idle");
  return changed;
}
