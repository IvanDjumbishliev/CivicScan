// On-device check for the VL53L1X distance sensor, in bring-up order: I2C reply,
// model ID, driver setup, then a batch of range samples. After the tests it keeps
// printing readings so a target can be moved by hand.
//
// Bus pins come from include/config.h. Sensor settings must match src/distance.cpp.
// Point the sensor at a flat, matte surface roughly 100-1000 mm away.
#include <Arduino.h>
#include <VL53L1X.h>
#include <Wire.h>
#include <unity.h>

#include "config.h"

namespace {
constexpr uint8_t kAddress = 0x29;
constexpr uint16_t kModelId = 0xEACC;
constexpr int kSamples = 20;
constexpr int kMinValidSamples = 15;
constexpr int kMinDistanceMm = 30;
constexpr int kMaxDistanceMm = 4000;  // long distance mode limit in good conditions
constexpr uint32_t kSampleTimeoutMs = 500;

VL53L1X sensor;
bool present = false;
bool identified = false;
bool ranging = false;

bool waitForData() {
  const uint32_t start = millis();
  while (!sensor.dataReady()) {
    if (millis() - start > kSampleTimeoutMs) return false;
    delay(2);
  }
  return true;
}

// With the weak internal pull-down enabled, a pin reads HIGH only if something
// stronger pulls it up, such as the resistors on a powered sensor breakout.
void reportPullups() {
  for (const int pin : {13, 14, 15}) {
    pinMode(pin, INPUT_PULLDOWN);
    delay(5);
    const bool high = digitalRead(pin);
    Serial.printf("GPIO%d: %s\n", pin, high ? "pulled up externally" : "no external pull-up");
    pinMode(pin, INPUT);
  }
}

// Looks for the sensor on other pin pairings, including swapped wires.
void searchOtherPins() {
  const int pairs[][2] = {{13, 14}, {14, 13}, {14, 15}, {15, 14}, {13, 15}, {15, 13}};
  bool found = false;
  for (const auto& pair : pairs) {
    Wire.end();
    if (!Wire.begin(pair[0], pair[1], 100000)) continue;
    Wire.setTimeOut(30);
    Wire.beginTransmission(kAddress);
    if (Wire.endTransmission() != 0) continue;
    Serial.printf("Sensor replies with SDA=GPIO%d, SCL=GPIO%d\n", pair[0], pair[1]);
    found = true;
  }
  if (!found) Serial.println("No reply at 0x29 on any pairing of GPIO13, 14 and 15.");
  Wire.end();
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);
}

// Separates "the bus stopped working" from "the bus works but ranging does not".
void reportTimeout(int sample) {
  const uint16_t id = sensor.readReg16Bit(VL53L1X::IDENTIFICATION__MODEL_ID);
  const int busStatus = sensor.last_status;  // 0 means the address write was acknowledged
  Serial.printf("Timeout at sample %d: model ID now 0x%04x, I2C status %d\n", sample, id, busStatus);
  Serial.println(id == kModelId && busStatus == 0
                     ? "Bus still works, but the sensor produced no measurement."
                     : "I2C communication was lost after setup.");
}

void test_sensor_answers_on_i2c() {
  int found = 0;
  for (uint8_t address = 8; address < 120; ++address) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() != 0) continue;
    Serial.printf("I2C device at 0x%02x\n", address);
    ++found;
    if (address == kAddress) present = true;
  }
  Serial.printf("I2C scan on SDA=%d SCL=%d: %d device(s)\n", Config::sda, Config::scl, found);
  if (!present) searchOtherPins();
  TEST_ASSERT_TRUE_MESSAGE(present, "nothing at 0x29: check power, ground, SDA and SCL");
}

void test_model_id_is_vl53l1x() {
  if (!present) TEST_IGNORE_MESSAGE("skipped: no device at 0x29");
  const uint16_t id = sensor.readReg16Bit(VL53L1X::IDENTIFICATION__MODEL_ID);
  Serial.printf("Model ID: 0x%04x\n", id);
  TEST_ASSERT_EQUAL_HEX16_MESSAGE(kModelId, id, "device at 0x29 is not a VL53L1X");
  identified = true;
}

void test_driver_starts_ranging() {
  if (!identified) TEST_IGNORE_MESSAGE("skipped: sensor not identified");
  TEST_ASSERT_TRUE_MESSAGE(sensor.init(), "init failed");
  TEST_ASSERT_TRUE_MESSAGE(sensor.setDistanceMode(VL53L1X::Long), "could not set long mode");
  TEST_ASSERT_TRUE_MESSAGE(sensor.setMeasurementTimingBudget(50000), "could not set timing budget");
  sensor.startContinuous(Config::sampleMs);
  ranging = true;
}

void test_samples_are_valid_and_in_range() {
  if (!ranging) TEST_IGNORE_MESSAGE("skipped: ranging not started");
  int valid = 0;
  int minMm = INT32_MAX;
  int maxMm = 0;
  long totalMm = 0;
  for (int i = 0; i < kSamples; ++i) {
    const bool ready = waitForData();
    if (!ready) reportTimeout(i + 1);
    TEST_ASSERT_TRUE_MESSAGE(ready, "timed out waiting for a sample");
    const int mm = sensor.read(false);
    const auto status = sensor.ranging_data.range_status;
    Serial.printf("sample %2d: %4d mm (%s)\n", i + 1, mm, VL53L1X::rangeStatusToString(status));
    if (status != VL53L1X::RangeValid || mm < kMinDistanceMm || mm > kMaxDistanceMm) continue;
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
                                           "too few valid samples: aim at a matte surface 100-1000 mm away");
}
}  // namespace

void setup() {
  Serial.begin(115200);
  delay(2000);
  reportPullups();  // must run before Wire takes over the pins
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);
  sensor.setTimeout(kSampleTimeoutMs);

  UNITY_BEGIN();
  RUN_TEST(test_sensor_answers_on_i2c);
  RUN_TEST(test_model_id_is_vl53l1x);
  RUN_TEST(test_driver_starts_ranging);
  RUN_TEST(test_samples_are_valid_and_in_range);
  UNITY_END();

  if (ranging) Serial.println("Live readings: move a target to check that the distance follows it.");
}

// signal: light returned from the target. ambient: surrounding infrared light.
// The uptime restarts near zero if the board resets.
void loop() {
  static int count = 0;
  if (ranging && waitForData()) {
    const int mm = sensor.read(false);
    const auto& data = sensor.ranging_data;
    Serial.printf("[%6lu s] %4d mm (%s), signal %.2f, ambient %.2f MCPS\n", millis() / 1000, mm,
                  VL53L1X::rangeStatusToString(data.range_status), data.peak_signal_count_rate_MCPS,
                  data.ambient_count_rate_MCPS);
  } else if (ranging) {
    reportTimeout(++count);  // never go quiet when measurements stop
  }
  delay(300);
}
