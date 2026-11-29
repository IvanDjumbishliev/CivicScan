#include "camera.h"
#include <Arduino.h>

bool Camera::begin() {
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
  // SVGA (800x600) needs PSRAM. Without it, fall back to a frame that fits internal RAM.
  config.frame_size = psramFound() ? FRAMESIZE_SVGA : FRAMESIZE_QVGA;
  config.jpeg_quality = psramFound() ? 12 : 15;  // lower number means less compression
  config.fb_count = 1;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  config.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  Serial.printf("Camera init: PSRAM %s, frame size %s\n", psramFound() ? "found" : "not found",
                psramFound() ? "SVGA" : "QVGA");
  const esp_err_t err = esp_camera_init(&config);
  ready_ = err == ESP_OK;
  if (!ready_) Serial.printf("esp_camera_init failed: 0x%x\n", err);
  return ready_;
}

uint64_t Camera::frameUptimeMs(const camera_fb_t& frame) {
  return uint64_t(frame.timestamp.tv_sec) * 1000 + frame.timestamp.tv_usec / 1000;
}

camera_fb_t* Camera::capture(uint64_t earliestMs) const {
  if (!ready_) return nullptr;
  for (int attempt = 0; attempt < 2; ++attempt) {
    auto* frame = esp_camera_fb_get();
    if (!frame || frameUptimeMs(*frame) >= earliestMs) return frame;
    release(frame);
  }
  return nullptr;
}
void Camera::release(camera_fb_t* frame) const { if (frame) esp_camera_fb_return(frame); }
