#include "distance.h"
#include "hcsr04.h"

bool DistanceSensor::begin() {
  Hcsr04::begin();
  delay(50);  // let the module settle after power-up
  return Hcsr04::present();
}

// Callers must leave at least 60 ms between reads (Config::sampleMs is 100).
int DistanceSensor::readMm() { return Hcsr04::distanceFromEchoUs(Hcsr04::ping()); }
