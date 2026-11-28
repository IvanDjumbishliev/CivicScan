#include "mpu6050.h"
#include "config.h"
#include <Arduino.h>
#include <Wire.h>
#include <string.h>

namespace {
constexpr uint8_t kRegConfig = 0x1A;
constexpr uint8_t kRegGyroConfig = 0x1B;
constexpr uint8_t kRegAccelConfig = 0x1C;
constexpr uint8_t kRegData = 0x3B;
constexpr uint8_t kRegSignalPathReset = 0x68;
constexpr uint8_t kRegPowerManagement1 = 0x6B;
constexpr uint8_t kRegPowerManagement2 = 0x6C;
constexpr uint8_t kRegWhoAmI = 0x75;
constexpr uint8_t kChipId = 0x68;
constexpr uint8_t kAwake = 0x01;  // awake, clocked from the X gyro
// Sensor noise changes real data constantly. This many identical blocks in a row,
// temperature included, means the sensor is not measuring.
constexpr uint32_t kStuckReads = 20;
constexpr uint32_t kRetryReads = 50;

constexpr float kGravityMps2 = 9.80665f;
// Wider than the bench test so that road bumps are less likely to clip.
constexpr float kAccelLsbPerG = 4096.0f;       // +/-8 g
constexpr float kGyroLsbPerDegreeS = 65.5f;    // +/-500 deg/s
}

bool Mpu6050::writeRegister(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(address_);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool Mpu6050::readRegisters(uint8_t reg, uint8_t* out, size_t length) {
  Wire.beginTransmission(address_);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(address_, static_cast<uint8_t>(length)) != length) return false;
  for (size_t i = 0; i < length; ++i) out[i] = Wire.read();
  return true;
}

bool Mpu6050::configure() {
  // Full reset first: a restart of the ESP32 does not power-cycle the sensor.
  if (!writeRegister(kRegPowerManagement1, 0x80)) return false;
  delay(100);
  if (!writeRegister(kRegSignalPathReset, 0x07)) return false;
  delay(100);
  if (!writeRegister(kRegPowerManagement1, kAwake)) return false;
  delay(100);
  if (!writeRegister(kRegPowerManagement2, 0x00)) return false;  // no axis in standby
  return writeRegister(kRegConfig, 0x03) &&  // low-pass filter, about 44 Hz
         writeRegister(kRegGyroConfig, 0x08) && writeRegister(kRegAccelConfig, 0x10);
}

bool Mpu6050::begin() {
  Wire.begin(Config::sda, Config::scl, 100000);
  Wire.setTimeOut(30);
  for (const uint8_t candidate : {0x68, 0x69}) {
    address_ = candidate;
    uint8_t id = 0;
    if (readRegisters(kRegWhoAmI, &id, 1) && id == kChipId && configure()) {
      delay(100);
      if (dataChanges()) return true;
      break;
    }
  }
  address_ = 0;
  return false;
}

// True once any of several data blocks differs from the first.
bool Mpu6050::dataChanges() {
  uint8_t first[14];
  if (!readRegisters(kRegData, first, sizeof(first))) return false;
  for (uint32_t i = 0; i < kStuckReads; ++i) {
    delay(10);
    uint8_t next[14];
    if (!readRegisters(kRegData, next, sizeof(next))) return false;
    if (memcmp(first, next, sizeof(first)) != 0) return true;
  }
  Serial.print("MPU6050 answers but its data never changes. Raw bytes:");
  for (const uint8_t byte : first) Serial.printf(" %02x", byte);
  Serial.println();
  return false;
}

MotionSample Mpu6050::read() {
  MotionSample sample;
  if (!address_) return sample;
  // A power dip resets the sensor to sleep with default ranges. Report nothing
  // until it is configured again, rather than wrongly scaled values.
  uint8_t power = 0;
  if (!readRegisters(kRegPowerManagement1, &power, 1)) return sample;
  if (power != kAwake) {
    configure();
    return sample;
  }
  uint8_t bytes[14];  // accel X/Y/Z, temperature, gyro X/Y/Z, big-endian
  if (!readRegisters(kRegData, bytes, sizeof(bytes))) return sample;
  unchanged_ = memcmp(bytes, previous_, sizeof(bytes)) == 0 ? unchanged_ + 1 : 0;
  memcpy(previous_, bytes, sizeof(bytes));
  if (unchanged_ >= kStuckReads) {
    if (unchanged_ % kRetryReads == 0) configure();
    return sample;
  }
  // Not named "word": Arduino.h defines word(...) as a macro that would replace it.
  const auto readInt16 = [&](int index) { return static_cast<int16_t>((bytes[2 * index] << 8) | bytes[2 * index + 1]); };
  for (int axis = 0; axis < 3; ++axis) {
    sample.accelerationMps2[axis] = readInt16(axis) / kAccelLsbPerG * kGravityMps2;
    sample.angularVelocityRadS[axis] = readInt16(4 + axis) / kGyroLsbPerDegreeS * DEG_TO_RAD;
  }
  sample.available = true;
  return sample;
}
