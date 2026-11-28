#pragma once

class DistanceSensor {
 public:
  bool begin();
  int readMm();
};
