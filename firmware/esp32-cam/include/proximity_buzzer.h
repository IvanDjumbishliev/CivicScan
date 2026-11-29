#pragma once
// Passive buzzer on an NPN transistor: the closer the target, the louder the
// beep. Pitch and rhythm stay fixed, and PWM duty cycle sets loudness.
//
// The base is on GPIO12, a boot strapping pin: if it is HIGH at reset, the board
// fails to boot. Nothing in the buzzer circuit may pull it up.
#include <Arduino.h>
#include <math.h>

namespace ProximityBuzzer {
constexpr int pin = 12;
constexpr int pwmChannel = 2;  // the camera uses channel 0 and its timer
constexpr int pwmBits = 12;
constexpr uint32_t toneHz = 2700;  // set to the buzzer's rated frequency
constexpr uint32_t pwmSteps = 1u << pwmBits;
constexpr uint32_t maxDutyPercent = 10;  // 50 would be the loudest square wave
constexpr uint32_t maxDuty = pwmSteps * maxDutyPercent / 100;
constexpr uint32_t minDuty = 80;  // quietest audible beep on this buzzer (about 2%)
constexpr int nearMm = 50;        // loudest at or below this distance
constexpr int farMm = 600;        // silent at or beyond this distance
constexpr uint32_t beepOnMs = 120;
constexpr uint32_t beepPeriodMs = 300;
// Twice the rate of the normal proximity beep: a distinct rhythm for "a hole was found in a
// photo", which is unrelated to how close anything currently is to the sensor.
constexpr uint32_t alertBeepOnMs = beepOnMs / 2;
constexpr uint32_t alertBeepPeriodMs = beepPeriodMs / 2;

// Returns 0 (silent) to maxDuty (loudest). A negative distance means no reading.
// Each millimetre closer multiplies the duty by the same factor, because hearing
// judges loudness by ratios rather than differences.
inline uint32_t dutyForDistance(int mm) {
  if (mm < 0 || mm >= farMm) return 0;
  if (mm <= nearMm) return maxDuty;
  const float closeness = static_cast<float>(farMm - mm) / (farMm - nearMm);
  return lroundf(minDuty * powf(static_cast<float>(maxDuty) / minDuty, closeness));
}

inline void silenceAtBoot() {
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
}

inline bool begin() {
  if (ledcSetup(pwmChannel, toneHz, pwmBits) <= 0) return false;
  ledcWrite(pwmChannel, 0);
  ledcAttachPin(pin, pwmChannel);
  return true;
}

inline void set(uint32_t duty) { ledcWrite(pwmChannel, duty); }

// Call often: switches the beep on and off for the given distance. When alert is true (a hole
// was just found in a photo), beeps at double the normal rate and stays at least quietly audible
// even if nothing is currently close, so the alert cannot go silent just because the proximity
// duty for the current distance happens to be zero.
inline void update(int mm, uint32_t now, bool alert = false) {
  const uint32_t period = alert ? alertBeepPeriodMs : beepPeriodMs;
  const uint32_t onMs = alert ? alertBeepOnMs : beepOnMs;
  if (now % period >= onMs) {
    set(0);
    return;
  }
  const uint32_t duty = dutyForDistance(mm);
  set(alert ? max(duty, minDuty) : duty);
}
}  // namespace ProximityBuzzer
