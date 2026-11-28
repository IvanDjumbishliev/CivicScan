// On-device check for the proximity buzzer driven by the HC-SR04: the closer the
// target, the louder the beep. Wiring and settings are in include/hcsr04.h and
// include/proximity_buzzer.h.
//
// The tests check the loudness mapping and sensor startup. They cannot hear the
// buzzer, so confirm the sweep and the live response by ear.
#include <Arduino.h>
#include <unity.h>

#include "hcsr04.h"
#include "proximity_buzzer.h"

namespace {
int distanceMm = -1;
uint32_t lastPingAt = 0;
uint32_t lastPrintAt = 0;

void test_loudness_follows_distance() {
  using namespace ProximityBuzzer;
  TEST_ASSERT_EQUAL_UINT32(0, dutyForDistance(-1));
  TEST_ASSERT_EQUAL_UINT32(0, dutyForDistance(farMm));
  TEST_ASSERT_EQUAL_UINT32(0, dutyForDistance(farMm + 500));
  TEST_ASSERT_EQUAL_UINT32(maxDuty, dutyForDistance(nearMm));
  TEST_ASSERT_EQUAL_UINT32(maxDuty, dutyForDistance(0));
  uint32_t previous = maxDuty;
  for (int mm = nearMm; mm < farMm; ++mm) {
    const uint32_t duty = dutyForDistance(mm);
    TEST_ASSERT_TRUE_MESSAGE(duty <= previous, "loudness rose as the target moved away");
    TEST_ASSERT_TRUE_MESSAGE(duty >= minDuty, "too quiet inside the beep range");
    previous = duty;
  }
}

void test_buzzer_pwm_starts() {
  TEST_ASSERT_TRUE_MESSAGE(ProximityBuzzer::begin(), "PWM setup failed");
  Serial.println("Listen: four beeps, each louder than the last.");
  for (const int mm : {550, 400, 200, 50}) {
    const uint32_t duty = ProximityBuzzer::dutyForDistance(mm);
    Serial.printf("  as if %d mm: duty %u/%u\n", mm, duty, ProximityBuzzer::pwmSteps);
    ProximityBuzzer::set(duty);
    delay(400);
    ProximityBuzzer::set(0);
    delay(400);
  }
}

void test_distance_sensor_replies() {
  TEST_ASSERT_TRUE_MESSAGE(Hcsr04::present(), "HC-SR04 did not reply: run test_hcsr04 first");
}
}  // namespace

void setup() {
  ProximityBuzzer::silenceAtBoot();
  Hcsr04::begin();
  Serial.begin(115200);
  delay(2000);

  UNITY_BEGIN();
  RUN_TEST(test_loudness_follows_distance);
  RUN_TEST(test_buzzer_pwm_starts);
  RUN_TEST(test_distance_sensor_replies);
  UNITY_END();

  Serial.println("Live: move a target toward the sensor; beeps should get louder.");
}

void loop() {
  const uint32_t now = millis();
  if (now - lastPingAt >= Config::sampleMs) {
    lastPingAt = now;
    distanceMm = Hcsr04::distanceFromEchoUs(Hcsr04::ping());
  }
  ProximityBuzzer::update(distanceMm, millis());

  if (now - lastPrintAt >= 500) {
    lastPrintAt = now;
    const uint32_t duty = ProximityBuzzer::dutyForDistance(distanceMm);
    if (distanceMm < 0) Serial.println("no usable reading (silent)");
    else if (!duty) Serial.printf("distance %d mm: out of beep range (silent)\n", distanceMm);
    else Serial.printf("distance %d mm: duty %u/%u\n", distanceMm, duty, ProximityBuzzer::pwmSteps);
  }
  delay(5);
}
