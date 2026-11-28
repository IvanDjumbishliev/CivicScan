// All hardware together: OV3660 camera, HC-SR04, MPU6050 and proximity buzzer.
// Each part is checked alone, then all run at once to expose power, pin or timing
// conflicts. A failed part does not stop the others. Wi-Fi is not exercised.
//
// Keep the board still and face a flat surface 100-500 mm away until the results
// print. For a viewable camera image, use test_ov3660.
#include <Arduino.h>
#include <Wire.h>
#include <math.h>
#include <unity.h>

#include "camera.h"
#include "config.h"
#include "hcsr04.h"
#include "proximity_buzzer.h"

// PlatformIO tests do not build src/, so include the firmware camera driver to
// test the same settings the firmware uses.
#include "../../src/camera.cpp"

namespace {
constexpr uint16_t kOv3660ProductId = 0x3660;
constexpr float kGravityMps2 = 9.80665f;
constexpr uint32_t kStressMs = 15000;
constexpr uint32_t kMotionPeriodMs = 100;
constexpr uint32_t kFramePeriodMs = 1000;
constexpr uint32_t kPrintPeriodMs = 1000;

Camera camera;
bool cameraReady = false;
bool distanceReady = false;
bool motionReady = false;
bool buzzerReady = false;
uint8_t mpuAddress = 0;

struct Status {
  int distanceMm = -1;
  float accelerationMagnitudeMps2 = NAN;
  size_t frameBytes = 0;
  uint32_t pings = 0, validPings = 0;
  uint32_t motionReads = 0, motionFailures = 0;
  uint32_t frames = 0, frameFailures = 0;
} status;

bool readMpu(uint8_t reg, uint8_t* out, uint8_t length) {
  Wire.beginTransmission(mpuAddress);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(mpuAddress, length) != length) return false;
  for (uint8_t i = 0; i < length; ++i) out[i] = Wire.read();
  return true;
}

bool writeMpu(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(mpuAddress);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

// Acceleration magnitude at the +/-2 g range, or NAN if the read fails.
float readAccelerationMagnitudeMps2() {
  uint8_t bytes[6];
  if (!readMpu(0x3B, bytes, sizeof(bytes))) return NAN;
  float sum = 0;
  for (int axis = 0; axis < 3; ++axis) {
    const int16_t raw = static_cast<int16_t>((bytes[2 * axis] << 8) | bytes[2 * axis + 1]);
    const float mps2 = raw / 16384.0f * kGravityMps2;
    sum += mps2 * mps2;
  }
  return sqrtf(sum);
}

// Captures one frame. Returns its size, or 0 if it is missing or not a JPEG.
size_t captureFrame() {
  camera_fb_t* frame = camera.capture(0);
  if (!frame) return 0;
  const bool jpeg = frame->len > 1000 && frame->buf[0] == 0xFF && frame->buf[1] == 0xD8;
  const size_t length = jpeg ? frame->len : 0;
  camera.release(frame);
  return length;
}

// One pass of every device. Each runs on its own period.
void runDevices() {
  static uint32_t lastPingAt = 0, lastMotionAt = 0, lastFrameAt = 0;
  const uint32_t now = millis();
  if (distanceReady && now - lastPingAt >= Config::sampleMs) {
    lastPingAt = now;
    status.distanceMm = Hcsr04::distanceFromEchoUs(Hcsr04::ping());
    ++status.pings;
    if (status.distanceMm >= 0) ++status.validPings;
  }
  if (motionReady && now - lastMotionAt >= kMotionPeriodMs) {
    lastMotionAt = now;
    status.accelerationMagnitudeMps2 = readAccelerationMagnitudeMps2();
    ++status.motionReads;
    if (isnan(status.accelerationMagnitudeMps2)) ++status.motionFailures;
  }
  if (cameraReady && now - lastFrameAt >= kFramePeriodMs) {
    lastFrameAt = now;
    status.frameBytes = captureFrame();
    ++status.frames;
    if (!status.frameBytes) ++status.frameFailures;
  }
  if (buzzerReady) ProximityBuzzer::update(status.distanceMm, millis());
}

void printStatus() {
  static uint32_t lastPrintAt = 0;
  if (millis() - lastPrintAt < kPrintPeriodMs) return;
  lastPrintAt = millis();
  Serial.printf("[%5lu s] distance %4d mm | accel %5.2f m/s2 | frame %6u B | failed: motion %u/%u, camera %u/%u\n",
                millis() / 1000, status.distanceMm, status.accelerationMagnitudeMps2,
                static_cast<unsigned>(status.frameBytes), status.motionFailures, status.motionReads,
                status.frameFailures, status.frames);
}

void test_camera_captures_jpeg() {
  TEST_ASSERT_TRUE_MESSAGE(camera.begin(), "camera init failed: check ribbon cable and power");
  sensor_t* sensor = esp_camera_sensor_get();
  TEST_ASSERT_NOT_NULL(sensor);
  TEST_ASSERT_EQUAL_HEX16_MESSAGE(kOv3660ProductId, sensor->id.PID, "detected sensor is not an OV3660");
  TEST_ASSERT_TRUE_MESSAGE(captureFrame() > 0, "no valid JPEG frame");
  cameraReady = true;
}

void test_distance_sensor_measures() {
  TEST_ASSERT_TRUE_MESSAGE(Hcsr04::present(), "HC-SR04 did not reply: check 5 V, GND, TRIG and ECHO divider");
  distanceReady = true;
  int valid = 0;
  for (int i = 0; i < 10; ++i) {
    delay(60);
    const int mm = Hcsr04::distanceFromEchoUs(Hcsr04::ping());
    Serial.printf("distance sample %d: %d mm\n", i + 1, mm);
    if (mm >= 0) ++valid;
  }
  TEST_ASSERT_GREATER_OR_EQUAL_INT_MESSAGE(7, valid, "too few valid samples: face a flat surface");
}

void test_motion_sensor_reads_gravity() {
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);
  for (const uint8_t address : {0x68, 0x69}) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      mpuAddress = address;
      break;
    }
  }
  TEST_ASSERT_TRUE_MESSAGE(mpuAddress != 0, "no MPU6050 at 0x68 or 0x69");
  uint8_t id = 0;
  TEST_ASSERT_TRUE_MESSAGE(readMpu(0x75, &id, 1), "could not read WHO_AM_I");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0x68, id, "chip ID is not an MPU6050");
  TEST_ASSERT_TRUE_MESSAGE(writeMpu(0x6B, 0x01), "wake failed");
  delay(100);
  TEST_ASSERT_TRUE_MESSAGE(writeMpu(0x1C, 0x00), "accelerometer setup failed");
  delay(100);
  motionReady = true;
  TEST_ASSERT_FLOAT_WITHIN_MESSAGE(1.5f, kGravityMps2, readAccelerationMagnitudeMps2(),
                                   "resting acceleration should be close to gravity");
}

void test_buzzer_starts() {
  TEST_ASSERT_TRUE_MESSAGE(ProximityBuzzer::begin(), "PWM setup failed");
  buzzerReady = true;
  Serial.println("Listen: two beeps, the second louder.");
  for (const int mm : {500, 50}) {
    ProximityBuzzer::set(ProximityBuzzer::dutyForDistance(mm));
    delay(300);
    ProximityBuzzer::set(0);
    delay(300);
  }
}

void test_all_devices_run_together() {
  if (!cameraReady && !distanceReady && !motionReady) TEST_IGNORE_MESSAGE("skipped: no device started");
  status = Status{};
  Serial.printf("Running every started device together for %u s...\n", kStressMs / 1000);
  const uint32_t start = millis();
  while (millis() - start < kStressMs) {
    runDevices();
    printStatus();
    delay(5);
  }
  Serial.printf("Valid distance %u/%u, motion failures %u/%u, camera failures %u/%u\n", status.validPings,
                status.pings, status.motionFailures, status.motionReads, status.frameFailures, status.frames);
  if (cameraReady) TEST_ASSERT_EQUAL_UINT32_MESSAGE(0, status.frameFailures, "camera failed while sharing the board");
  if (motionReady) TEST_ASSERT_EQUAL_UINT32_MESSAGE(0, status.motionFailures, "I2C failed while sharing the board");
  if (distanceReady) {
    TEST_ASSERT_TRUE_MESSAGE(status.validPings * 10 >= status.pings * 7, "under 70% of distance readings were valid");
  }
  // A pass here covers only the devices that started.
  TEST_ASSERT_TRUE_MESSAGE(cameraReady && distanceReady && motionReady && buzzerReady,
                           "started devices ran, but at least one device is missing");
}
}  // namespace

void setup() {
  ProximityBuzzer::silenceAtBoot();
  Hcsr04::begin();
  Serial.begin(115200);
  delay(2000);

  UNITY_BEGIN();
  RUN_TEST(test_camera_captures_jpeg);
  RUN_TEST(test_distance_sensor_measures);
  RUN_TEST(test_motion_sensor_reads_gravity);
  RUN_TEST(test_buzzer_starts);
  RUN_TEST(test_all_devices_run_together);
  UNITY_END();

  Serial.println("Live: move a target to change loudness; tilt the board to check motion.");
}

void loop() {
  runDevices();
  printStatus();
  delay(5);
}
