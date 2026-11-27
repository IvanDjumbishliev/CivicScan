#include "distance.h"
#include "config.h"
#include <Wire.h>

bool DistanceSensor::begin() {
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);
  for (uint8_t address = 8; address < 120; ++address) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) Serial.printf("I2C device at 0x%02x\n", address);
  }
  sensor_.setTimeout(35);
  if (!sensor_.init() || !sensor_.setDistanceMode(VL53L1X::Short) || !sensor_.setMeasurementTimingBudget(33000)) return false;
  sensor_.startContinuous(Config::sampleMs);
  ready_ = true;
  return true;
}

int DistanceSensor::readMm() {
  if (!ready_ || !sensor_.dataReady()) return -1;
  const int distance = sensor_.read(false);
  return sensor_.ranging_data.range_status == VL53L1X::RangeValid ? distance : -1;
}
