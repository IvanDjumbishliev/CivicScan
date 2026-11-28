// On-device check for the OV3660 sensor. Initializes the camera, verifies the
// sensor ID, captures one SVGA JPEG, and streams it over serial so that
// tools/save_capture.py can write it to disk and open it.
//
// Pin map must match src/camera.cpp (AI-Thinker ESP32-CAM).
#include <Arduino.h>
#include <esp_camera.h>
#include <unity.h>

namespace {
constexpr uint16_t kOv3660ProductId = 0x3660;  // OV3660_PID in the esp32-camera driver
constexpr int kWarmupFrames = 8;               // let auto-exposure and white balance settle
constexpr size_t kMaxJpeg = 200000;

bool initCamera() {
  camera_config_t config{};
  config.pin_pwdn = 32;
  config.pin_reset = -1;
  config.pin_xclk = 0;
  config.pin_sccb_sda = 26;
  config.pin_sccb_scl = 27;
  config.pin_d0 = 5;
  config.pin_d1 = 18;
  config.pin_d2 = 19;
  config.pin_d3 = 21;
  config.pin_d4 = 36;
  config.pin_d5 = 39;
  config.pin_d6 = 34;
  config.pin_d7 = 35;
  config.pin_vsync = 25;
  config.pin_href = 23;
  config.pin_pclk = 22;
  config.xclk_freq_hz = 20000000;
  config.ledc_timer = LEDC_TIMER_0;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_SVGA;
  config.jpeg_quality = 12;
  config.fb_count = 2;
  config.grab_mode = CAMERA_GRAB_LATEST;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  return esp_camera_init(&config) == ESP_OK;
}

void test_ov3660_captures_valid_jpeg() {
  TEST_ASSERT_TRUE_MESSAGE(psramFound(), "PSRAM is required for SVGA JPEG frames");
  TEST_ASSERT_TRUE_MESSAGE(initCamera(), "esp_camera_init failed");

  sensor_t* sensor = esp_camera_sensor_get();
  TEST_ASSERT_NOT_NULL_MESSAGE(sensor, "no camera sensor detected");
  Serial.printf("Sensor PID: 0x%04x\n", sensor->id.PID);
  TEST_ASSERT_EQUAL_HEX16_MESSAGE(kOv3660ProductId, sensor->id.PID, "detected sensor is not an OV3660");

  camera_fb_t* frame = nullptr;
  for (int i = 0; i < kWarmupFrames; ++i) {
    if (frame) esp_camera_fb_return(frame);
    frame = esp_camera_fb_get();
    TEST_ASSERT_NOT_NULL_MESSAGE(frame, "frame capture failed during warm-up");
  }

  TEST_ASSERT_EQUAL_INT(PIXFORMAT_JPEG, frame->format);
  TEST_ASSERT_GREATER_THAN_UINT32_MESSAGE(1000, frame->len, "JPEG frame is implausibly small");
  TEST_ASSERT_LESS_OR_EQUAL_UINT32_MESSAGE(kMaxJpeg, frame->len, "JPEG frame exceeds host buffer limit");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0xFF, frame->buf[0], "missing JPEG SOI marker");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0xD8, frame->buf[1], "missing JPEG SOI marker");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0xFF, frame->buf[frame->len - 2], "missing JPEG EOI marker");
  TEST_ASSERT_EQUAL_HEX8_MESSAGE(0xD9, frame->buf[frame->len - 1], "missing JPEG EOI marker");

  // Framed binary output: BEGIN <length>\n, raw JPEG bytes, then END.
  Serial.printf("\nCAMERA_TEST_JPEG_BEGIN %u\n", static_cast<unsigned>(frame->len));
  Serial.flush();
  Serial.write(frame->buf, frame->len);
  Serial.flush();
  Serial.println("\nCAMERA_TEST_JPEG_END");

  esp_camera_fb_return(frame);
  esp_camera_deinit();
}
}  // namespace

void setup() {
  delay(2000);
  UNITY_BEGIN();
  RUN_TEST(test_ov3660_captures_valid_jpeg);
  UNITY_END();
}

void loop() {}
