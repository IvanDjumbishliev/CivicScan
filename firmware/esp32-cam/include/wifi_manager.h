#pragma once
#include <Arduino.h>

class WifiManager {
 public:
  void begin();
  bool tick(uint32_t now);
  String utcTimestamp(uint32_t ageMs = 0) const;
 private:
  uint32_t lastAttempt_ = 0;
  bool connected_ = false;
};
