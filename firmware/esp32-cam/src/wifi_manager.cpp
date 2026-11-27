#include "wifi_manager.h"
#include "config.h"
#include <WiFi.h>
#include <sys/time.h>

void WifiManager::begin() {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  if (strlen(CIVIC_WIFI_SSID)) WiFi.begin(CIVIC_WIFI_SSID, CIVIC_WIFI_PASSWORD);
}

bool WifiManager::tick(uint32_t now) {
  if (WiFi.status() == WL_CONNECTED) {
    if (!connected_) {
      connected_ = true;
      Serial.println(WiFi.localIP());
      configTime(0, 0, "pool.ntp.org", "time.google.com");
    }
    return true;
  }
  connected_ = false;
  if (strlen(CIVIC_WIFI_SSID) && now - lastAttempt_ >= 10000) {
    lastAttempt_ = now;
    WiFi.reconnect();
  }
  return false;
}

String WifiManager::utcTimestamp(uint32_t ageMs) const {
  timeval time{};
  gettimeofday(&time, nullptr);
  if (time.tv_sec < 1700000000) return {};
  const int64_t epochMs = int64_t(time.tv_sec) * 1000 + time.tv_usec / 1000 - ageMs;
  const time_t seconds = epochMs / 1000;
  tm utc{};
  gmtime_r(&seconds, &utc);
  char date[24];
  if (!strftime(date, sizeof(date), "%Y-%m-%dT%H:%M:%S", &utc)) return {};
  char millis[8];
  snprintf(millis, sizeof(millis), ".%03uZ", static_cast<unsigned>(epochMs % 1000));
  return String(date) + millis;
}
