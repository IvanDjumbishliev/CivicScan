// All hardware together: OV3660 camera, HC-SR04 and proximity buzzer.
// Each part is checked alone, then all run at once to expose power, pin or timing
// conflicts. A failed part does not stop the others. Wi-Fi is not exercised.
//
// Face a flat surface 100-500 mm away until the results
// print. For a viewable camera image, use test_ov3660.
#include <Arduino.h>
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
constexpr uint32_t kStressMs = 15000;
constexpr uint32_t kFramePeriodMs = 1000;
constexpr uint32_t kPrintPeriodMs = 1000;

Camera camera;
bool cameraReady = false;
bool distanceReady = false;
bool buzzerReady = false;

struct Status {
  int distanceMm = -1;
  size_t frameBytes = 0;
  uint32_t pings = 0, validPings = 0;
  uint32_t frames = 0, frameFailures = 0;
} status;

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
  static uint32_t lastPingAt = 0, lastFrameAt = 0;
  const uint32_t now = millis();
  if (distanceReady && now - lastPingAt >= Config::sampleMs) {
    lastPingAt = now;
    status.distanceMm = Hcsr04::distanceFromEchoUs(Hcsr04::ping());
    ++status.pings;
    if (status.distanceMm >= 0) ++status.validPings;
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
  Serial.printf("[%5lu s] distance %4d mm | frame %6u B | failed camera %u/%u\n", millis() / 1000, status.distanceMm,
                static_cast<unsigned>(status.frameBytes), status.frameFailures, status.frames);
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
  if (!cameraReady && !distanceReady) TEST_IGNORE_MESSAGE("skipped: no device started");
  status = Status{};
  Serial.printf("Running every started device together for %u s...\n", kStressMs / 1000);
  const uint32_t start = millis();
  while (millis() - start < kStressMs) {
    runDevices();
    printStatus();
    delay(5);
  }
  Serial.printf("Valid distance %u/%u, camera failures %u/%u\n", status.validPings, status.pings, status.frameFailures,
                status.frames);
  if (cameraReady) TEST_ASSERT_EQUAL_UINT32_MESSAGE(0, status.frameFailures, "camera failed while sharing the board");
  if (distanceReady) {
    TEST_ASSERT_TRUE_MESSAGE(status.validPings * 10 >= status.pings * 7, "under 70% of distance readings were valid");
  }
  // A pass here covers only the devices that started.
  TEST_ASSERT_TRUE_MESSAGE(cameraReady && distanceReady && buzzerReady,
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
  RUN_TEST(test_buzzer_starts);
  RUN_TEST(test_all_devices_run_together);
  UNITY_END();

  Serial.println("Live: move a target to change loudness.");
}

void loop() {
  runDevices();
  printStatus();
  delay(5);
}
