#pragma once
#include <esp_camera.h>

class Camera {
 public:
  bool begin();
  camera_fb_t* capture(uint64_t earliestMs) const;
  static uint64_t frameUptimeMs(const camera_fb_t& frame);
  void release(camera_fb_t* frame) const;
 private:
  bool ready_ = false;
};
