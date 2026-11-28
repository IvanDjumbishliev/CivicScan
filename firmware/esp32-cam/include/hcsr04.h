#pragma once
// HC-SR04 ultrasonic ranging, shared by the firmware and the on-device tests.
// ECHO is a 5 V signal: it must reach the ESP32 through the 1k/2k divider.
#include <Arduino.h>

#include "config.h"

namespace Hcsr04 {
constexpr uint32_t echoTimeoutUs = 30000;  // about 5 m there and back
constexpr float soundMmPerUs = 0.343f;     // in air at about 20 C
constexpr int minDistanceMm = 20;
constexpr int maxDistanceMm = 4000;

inline void begin() {
  pinMode(Config::trigPin, OUTPUT);
  digitalWrite(Config::trigPin, LOW);
  pinMode(Config::echoPin, INPUT);  // the 2k divider resistor holds the line low
}

// The echo pulse covers the trip to the target and back. -1 means no reading.
inline int distanceFromEchoUs(uint32_t echoUs) {
  if (echoUs == 0) return -1;
  const int mm = static_cast<int>(echoUs * soundMmPerUs / 2.0f + 0.5f);
  return mm >= minDistanceMm && mm <= maxDistanceMm ? mm : -1;
}

inline void trigger() {
  digitalWrite(Config::trigPin, LOW);
  delayMicroseconds(5);
  digitalWrite(Config::trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(Config::trigPin, LOW);
}

// Returns the echo pulse width, or 0 if there was no complete pulse.
// Leave at least 60 ms between calls so earlier echoes die out.
inline uint32_t ping() {
  if (digitalRead(Config::echoPin) == HIGH) return 0;  // previous echo has not ended
  trigger();
  return pulseIn(Config::echoPin, HIGH, echoTimeoutUs);
}

// True if the module starts an echo pulse after a trigger. It does so even with
// no target in range, so this detects the sensor rather than a surface.
inline bool present() {
  if (digitalRead(Config::echoPin) == HIGH) return false;
  trigger();
  const uint32_t start = micros();
  while (micros() - start < 5000) {
    if (digitalRead(Config::echoPin) == HIGH) return true;
  }
  return false;
}
}  // namespace Hcsr04
