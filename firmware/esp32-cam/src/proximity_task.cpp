#include "proximity_task.h"
#include "config.h"
#include "proximity_buzzer.h"

bool ProximityTask::start(DistanceSensor& sensor) {
  sensor_ = &sensor;
  // Same core as loop(), at a higher priority, so network code cannot delay it.
  return xTaskCreatePinnedToCore(run, "proximity", 3072, this, 2, nullptr, ARDUINO_RUNNING_CORE) == pdPASS;
}

int ProximityTask::latestMm() const { return latestMm_; }

void ProximityTask::run(void* self) {
  auto& task = *static_cast<ProximityTask*>(self);
  const bool buzzer = ProximityBuzzer::begin();
  uint32_t lastPing = millis() - Config::sampleMs;
  for (;;) {
    if (millis() - lastPing >= Config::sampleMs) {
      lastPing = millis();
      task.latestMm_ = task.sensor_->readMm();
    }
    if (buzzer) ProximityBuzzer::update(task.latestMm_, millis(), task.alert_);
    vTaskDelay(pdMS_TO_TICKS(5));
  }
}
