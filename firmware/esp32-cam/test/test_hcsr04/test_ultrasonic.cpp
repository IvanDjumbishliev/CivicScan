// On-device check for the HC-SR04 ultrasonic sensor: idle ECHO level, a first
// reply, then a batch of samples. After the tests it keeps printing readings so a
// target can be moved by hand.
//
// Wiring: TRIG -> GPIO13. ECHO is a 5 V signal and must go through a divider:
//   ECHO --1k--+-- GPIO2
//              +--2k-- GND
// GPIO2 is a boot strapping pin and must not be held HIGH during reset or upload.
//
// Point the sensor squarely at a large, hard, flat surface 100-1000 mm away.
#include <Arduino.h>
#include <unity.h>

#include "hcsr04.h"

using Hcsr04::distanceFromEchoUs;
using Hcsr04::ping;

namespace {
constexpr uint32_t kPingGapMs = 60;  // lets earlier echoes die out
constexpr int kSamples = 20;
constexpr int kMinValidSamples = 15;

bool idle = false;
bool replied = false;

void test_distance_conversion() {
  TEST_ASSERT_EQUAL_INT(-1, distanceFromEchoUs(0));
  TEST_ASSERT_EQUAL_INT(-1, distanceFromEchoUs(50));     // closer than the minimum
  TEST_ASSERT_EQUAL_INT(172, distanceFromEchoUs(1000));  // 171.5 mm rounded
  TEST_ASSERT_EQUAL_INT(1000, distanceFromEchoUs(5831));
  TEST_ASSERT_EQUAL_INT(-1, distanceFromEchoUs(29000));  // beyond the maximum
}

void test_echo_idles_low() {
  int high = 0;
  for (int i = 0; i < 100; ++i) {
    high += digitalRead(Config::echoPin);
    delay(1);
  }
  TEST_ASSERT_EQUAL_INT_MESSAGE(0, high, "ECHO is high without a trigger: check the divider and wiring");
  idle = true;
}

void test_sensor_replies() {
  if (!idle) TEST_IGNORE_MESSAGE("skipped: ECHO not idle");
  uint32_t echoUs = 0;
  for (int i = 0; i < 5 && !echoUs; ++i) {
    echoUs = ping();
    delay(kPingGapMs);
  }
  TEST_ASSERT_TRUE_MESSAGE(echoUs > 0, "no echo pulse: check 5 V, GND, TRIG, ECHO divider and target");
  replied = true;
}

void test_samples_are_valid_and_in_range() {
  if (!replied) TEST_IGNORE_MESSAGE("skipped: no reply from sensor");
  int valid = 0;
  int minMm = INT32_MAX;
  int maxMm = 0;
  long totalMm = 0;
  for (int i = 0; i < kSamples; ++i) {
    const uint32_t echoUs = ping();
    const int mm = distanceFromEchoUs(echoUs);
    Serial.printf("sample %2d: echo %5u us, %4d mm\n", i + 1, echoUs, mm);
    delay(kPingGapMs);
    if (mm < 0) continue;
    ++valid;
    minMm = min(minMm, mm);
    maxMm = max(maxMm, mm);
    totalMm += mm;
  }
  if (valid) {
    Serial.printf("Valid %d/%d, min %d mm, max %d mm, mean %ld mm\n", valid, kSamples, minMm, maxMm,
                  totalMm / valid);
  }
  TEST_ASSERT_GREATER_OR_EQUAL_INT_MESSAGE(kMinValidSamples, valid,
                                           "too few valid samples: face a large flat surface 100-1000 mm away");
}
}  // namespace

void setup() {
  Hcsr04::begin();
  Serial.begin(115200);
  delay(2000);

  UNITY_BEGIN();
  RUN_TEST(test_distance_conversion);
  RUN_TEST(test_echo_idles_low);
  RUN_TEST(test_sensor_replies);
  RUN_TEST(test_samples_are_valid_and_in_range);
  UNITY_END();

  Serial.println("Live readings: compare against a ruler. -1 mm means no valid reading.");
}

void loop() {
  const uint32_t echoUs = ping();
  Serial.printf("[%6lu s] echo %5u us, %4d mm\n", millis() / 1000, echoUs, distanceFromEchoUs(echoUs));
  delay(300);
}
