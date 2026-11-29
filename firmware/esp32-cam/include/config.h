#pragma once
#include <Arduino.h>
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

namespace Config
{
    constexpr int sda = 14;
    constexpr int scl = 15;
    constexpr int trigPin = 13; // HC-SR04 TRIG
    constexpr int echoPin = 2;  // HC-SR04 ECHO through a 1k/2k divider
    constexpr uint32_t sampleMs = 100;
    constexpr uint32_t flushMs = 1000;
    constexpr uint32_t sessionPollMs = 2000;
    constexpr uint32_t heartbeatMs = 8000;
    constexpr uint32_t httpTimeoutMs = 1800;
    constexpr uint32_t candidateCooldownMs = 3000;
    constexpr int candidateDeviationMm = 45;
    constexpr size_t bufferSize = 32;
    constexpr size_t batchSize = 16;
    constexpr size_t maxJpeg = 200000;
}
