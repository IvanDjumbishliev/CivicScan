#pragma once
#include <VL53L1X.h>

class DistanceSensor {
 public:
  bool begin();
  int readMm();
 private:
  VL53L1X sensor_;
  bool ready_ = false;
};
