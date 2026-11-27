# Hardware and bring-up

The target is an ESP32-CAM-MB serving as USB/power/programming base for an assumed AI-Thinker ESP32-CAM module with OV2640. Confirm the markings and pinout on the actual module before connecting anything. The default firmware uses no microSD. The standard ESP32 dev board is a backup.

| Signal | Proposed connection | Bench check |
| --- | --- | --- |
| Camera | OV2640 ribbon connector on the ESP32-CAM | Confirm the board and ribbon orientation before powering it |
| VL53L1X SDA | GPIO13 | Confirm GPIO13 is free with microSD disabled and the breakout level is ESP32-compatible |
| VL53L1X SCL | GPIO14 | Check the same for GPIO14 and verify the shared bus pull-ups |
| VL53L1X address | Expect 7-bit 0x29 | Verify using the firmware I²C scan |
| Sensor ground | Common ESP32 and sensor ground | Check continuity with power off |
| Sensor power | Use the supply specified for the exact TOF400C carrier | Verify supply, regulator, and SDA/SCL pull-up levels against its documentation |
| Motion | Disabled | Identify the BMX 209 module, chip markings, supply, bus, I²C address, and register map before connecting it |

Use a stable USB supply suitable for the ESP32-CAM-MB and account for Wi-Fi/camera current peaks. Do not connect 5 V logic to ESP32 GPIO. The wiring above is a proposal pending checks on the actual board and carrier. Range readings depend on surface angle, lighting, vibration, and mounting height. Treat distances as experimental sensor-to-surface readings.

1. Bring up the camera and serial log on the standalone board.
2. Power off, confirm the VL53L1X breakout electrical specs, and add it to the proposed bus.
3. Confirm 0x29 appears and check stable samples on a fixed surface. Compare lighting and mounting configurations before choosing thresholds.
4. Provision network and API settings. Test live device registration, phone GPS, a consented JPEG trigger, and unplug/reconnect behavior before walking with the unit.
5. Record the exact motion module details before adding a real adapter.

The firmware targets 10 Hz with a 100 ms interval and batches up to 16 readings per request. HTTP and camera calls are synchronous, so acquisition can slow under weak connectivity. A finite buffer drops the oldest reading on overflow. NTP supplies UTC when available. Offline timing retains uptime and sequence, so observations can arrive without a location match.

References: [PlatformIO AI-Thinker board](https://docs.platformio.org/en/stable/boards/espressif32/esp32cam.html), [Espressif camera pin table](https://github.com/espressif/arduino-esp32/blob/master/libraries/ESP32/examples/Camera/CameraWebServer/camera_pins.h), [Pololu VL53L1X Arduino driver](https://github.com/pololu/vl53l1x-arduino).
