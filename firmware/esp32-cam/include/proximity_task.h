#pragma once
#include "distance.h"

// Owns the distance sensor and buzzer in its own task, so that blocking network
// and camera calls cannot stall ranging or leave a beep stuck on. After start(),
// nothing else may read the sensor.
class ProximityTask {
 public:
  bool start(DistanceSensor& sensor);
  // Latest distance in mm, at most about Config::sampleMs old. -1 means no reading.
  int latestMm() const;
  // Set from loop() when the server reports a hole found in a recent photo; read by this task's
  // own buzzer update. A plain bool write/read is already atomic on the ESP32 (single-byte,
  // aligned), the same reasoning as latestMm_ below.
  void setAlert(bool value) { alert_ = value; }

 private:
  static void run(void* self);
  DistanceSensor* sensor_ = nullptr;
  volatile int latestMm_ = -1;  // aligned 32-bit access is atomic on the ESP32
  volatile bool alert_ = false;
};
