// On-device check for the MPU6050 motion sensor, in bring-up order: I2C reply,
// chip ID, configuration, then a batch of samples taken with the board at rest.
// After the tests it keeps printing readings so the board can be moved by hand.
//
// Bus pins come from include/config.h. Keep the board still until the results print.
#include <Arduino.h>
#include <Wire.h>
#include <math.h>
#include <unity.h>

#include "config.h"

namespace {
constexpr uint8_t kAddresses[] = {0x68, 0x69};  // AD0 low, AD0 high
constexpr uint8_t kRegConfig = 0x1A;
constexpr uint8_t kRegGyroConfig = 0x1B;
constexpr uint8_t kRegAccelConfig = 0x1C;
constexpr uint8_t kRegData = 0x3B;
constexpr uint8_t kRegPowerManagement1 = 0x6B;
constexpr uint8_t kRegWhoAmI = 0x75;
constexpr uint8_t kChipId = 0x68;  // same value at either address

constexpr float kGravityMps2 = 9.80665f;
constexpr float kAccelLsbPerG = 16384.0f;          // +/-2 g range
constexpr float kGyroLsbPerDegreeS = 131.0f;       // +/-250 deg/s range
constexpr float kGravityToleranceMps2 = 1.5f;      // allows for an uncalibrated sensor
constexpr float kMaxRestingRateRadS = 0.40f;       // about 23 deg/s of uncalibrated offset
constexpr int kSamples = 50;

struct Sample {
  float accelerationMps2[3];
  float angularVelocityRadS[3];
  int16_t raw[7];
};

uint8_t address = 0;
bool identified = false;
bool configured = false;

bool writeRegister(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegisters(uint8_t reg, uint8_t* out, size_t length) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(address, static_cast<uint8_t>(length)) != length) return false;
  for (size_t i = 0; i < length; ++i) out[i] = Wire.read();
  return true;
}

// Data block: accel X/Y/Z, temperature, gyro X/Y/Z, each big-endian.
bool readSample(Sample& sample) {
  uint8_t bytes[14];
  if (!readRegisters(kRegData, bytes, sizeof(bytes))) return false;
  for (int i = 0; i < 7; ++i) {
    sample.raw[i] = static_cast<int16_t>((bytes[2 * i] << 8) | bytes[2 * i + 1]);
  }
  for (int axis = 0; axis < 3; ++axis) {
    sample.accelerationMps2[axis] = sample.raw[axis] / kAccelLsbPerG * kGravityMps2;
    sample.angularVelocityRadS[axis] = sample.raw[4 + axis] / kGyroLsbPerDegreeS * DEG_TO_RAD;
  }
  return true;
}

void printSample(const Sample& sample) {
  const float* a = sample.accelerationMps2;
  const float* w = sample.angularVelocityRadS;
  Serial.printf("accel m/s2 %6.2f %6.2f %6.2f | gyro rad/s %6.2f %6.2f %6.2f\n", a[0], a[1], a[2], w[0], w[1], w[2]);
}

void test_sensor_answers_on_i2c() {
  for (uint8_t candidate = 8; candidate < 120; ++candidate) {
    Wire.beginTransmission(candidate);
    if (Wire.endTransmission() != 0) continue;
    Serial.printf("I2C device at 0x%02x\n", candidate);
    if (!address && (candidate == kAddresses[0] || candidate == kAddresses[1])) address = candidate;
  }
  Serial.printf("I2C scan on SDA=%d SCL=%d complete\n", Config::sda, Config::scl);
  TEST_ASSERT_TRUE_MESSAGE(address != 0, "nothing at 0x68 or 0x69: check power, ground, SDA, SCL and AD0");
}

void test_chip_id_is_mpu6050() {
  if (!address) TEST_IGNORE_MESSAGE("skipped: no device at 0x68 or 0x69");
  uint8_t id = 0;
  TEST_ASSERT_TRUE_MESSAGE(readRegisters(kRegWhoAmI, &id, 1), "could not read WHO_AM_I");
  Serial.printf("WHO_AM_I at 0x%02x: 0x%02x\n", address, id);
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(kChipId, id, "chip ID is not an MPU6050 (may be a related part or a clone)");
  identified = true;
}

void test_sensor_accepts_configuration() {
  if (!identified) TEST_IGNORE_MESSAGE("skipped: sensor not identified");
  // Reset first, because restarting the ESP32 does not power-cycle the sensor.
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(kRegPowerManagement1, 0x80), "reset failed");
  delay(100);
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(0x68, 0x07), "signal path reset failed");
  delay(100);
  // The sensor powers up asleep. Wake it and clock it from the X gyro.
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(kRegPowerManagement1, 0x01), "wake failed");
  delay(100);
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(0x6C, 0x00), "could not leave standby");
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(kRegConfig, 0x03), "filter setup failed");  // about 44 Hz
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(kRegGyroConfig, 0x00), "gyro setup failed");
  TEST_ASSERT_TRUE_MESSAGE(writeRegister(kRegAccelConfig, 0x00), "accelerometer setup failed");
  uint8_t power = 0xFF;
  TEST_ASSERT_TRUE_MESSAGE(readRegisters(kRegPowerManagement1, &power, 1), "could not read back power state");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0x01, power, "sensor did not stay awake");
  delay(100);
  configured = true;
}

// Compares one 14-byte burst with the same registers read one at a time.
void printRawData() {
  uint8_t burst[14]{};
  const bool burstOk = readRegisters(kRegData, burst, sizeof(burst));
  Serial.printf("Raw burst (%s):", burstOk ? "ok" : "failed");
  for (const uint8_t byte : burst) Serial.printf(" %02x", byte);
  Serial.print("\nRaw single:    ");
  for (uint8_t i = 0; i < sizeof(burst); ++i) {
    uint8_t byte = 0;
    if (readRegisters(kRegData + i, &byte, 1)) Serial.printf(" %02x", byte);
    else Serial.print(" --");
  }
  Serial.println();
}

void test_resting_samples_are_plausible() {
  if (!configured) TEST_IGNORE_MESSAGE("skipped: sensor not configured");
  printRawData();
  float meanAcceleration[3]{};
  float meanRate[3]{};
  Sample first{};
  bool changed = false;
  for (int i = 0; i < kSamples; ++i) {
    Sample sample{};
    TEST_ASSERT_TRUE_MESSAGE(readSample(sample), "I2C read failed during sampling");
    if (i == 0) first = sample;
    else if (memcmp(first.raw, sample.raw, sizeof(first.raw)) != 0) changed = true;
    for (int axis = 0; axis < 3; ++axis) {
      meanAcceleration[axis] += sample.accelerationMps2[axis] / kSamples;
      meanRate[axis] += sample.angularVelocityRadS[axis] / kSamples;
    }
    if (i % 10 == 0) printSample(sample);
    delay(20);
  }
  const float gravity = sqrtf(meanAcceleration[0] * meanAcceleration[0] + meanAcceleration[1] * meanAcceleration[1] +
                              meanAcceleration[2] * meanAcceleration[2]);
  Serial.printf("Mean acceleration magnitude: %.2f m/s2\n", gravity);
  Serial.printf("Mean gyro rad/s: %.3f %.3f %.3f\n", meanRate[0], meanRate[1], meanRate[2]);

  TEST_ASSERT_TRUE_MESSAGE(changed, "readings are frozen: every sample was identical");
  TEST_ASSERT_FLOAT_WITHIN_MESSAGE(kGravityToleranceMps2, kGravityMps2, gravity,
                                   "resting acceleration should be close to gravity");
  for (int axis = 0; axis < 3; ++axis) {
    TEST_ASSERT_FLOAT_WITHIN_MESSAGE(kMaxRestingRateRadS, 0.0f, meanRate[axis],
                                     "gyro rate too high: keep the board still and rerun");
  }
}
}  // namespace

void setup() {
  Serial.begin(115200);
  delay(2000);
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);

  UNITY_BEGIN();
  RUN_TEST(test_sensor_answers_on_i2c);
  RUN_TEST(test_chip_id_is_mpu6050);
  RUN_TEST(test_sensor_accepts_configuration);
  RUN_TEST(test_resting_samples_are_plausible);
  UNITY_END();

  if (configured) Serial.println("Live readings: tilt and rotate the board to check each axis.");
}

void loop() {
  Sample sample{};
  if (configured) {
    if (readSample(sample)) printSample(sample);
    else Serial.println("I2C read failed");
  }
  delay(300);
}
