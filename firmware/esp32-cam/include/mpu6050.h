#pragma once
#include <stddef.h>
#include <stdint.h>

#include "motion.h"

// MPU6050 on the I2C pins in config.h. Values are uncalibrated.
class Mpu6050 final : public MotionSensor {
 public:
  bool begin() override;
  MotionSample read() override;

 private:
  bool configure();
  bool writeRegister(uint8_t reg, uint8_t value);
  bool readRegisters(uint8_t reg, uint8_t* out, size_t length);
  bool dataChanges();
  uint8_t address_ = 0;
  uint8_t previous_[14]{};
  uint32_t unchanged_ = 0;
};
