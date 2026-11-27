#pragma once

struct MotionSample {
  bool available = false;
  float accelerationMps2[3]{};
  float angularVelocityRadS[3]{};
};

class MotionSensor {
 public:
  virtual ~MotionSensor() = default;
  virtual bool begin() = 0;
  virtual MotionSample read() = 0;
};

class DisabledMotionSensor final : public MotionSensor {
 public:
  bool begin() override { return false; }
  MotionSample read() override { return {}; }
};
