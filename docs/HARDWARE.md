# Hardware and bring-up

The target is an ESP32-CAM-MB serving as USB/power/programming base for an assumed AI-Thinker ESP32-CAM module with an OV3660 camera. Confirm the markings and pinout on the actual module before connecting anything. The default firmware uses no microSD. The standard ESP32 dev board is a backup.

| Signal | Proposed connection | Bench check |
| --- | --- | --- |
| Camera | OV3660 ribbon connector on the ESP32-CAM | Confirm the board and ribbon orientation before powering it |
| HC-SR04 TRIG | GPIO13 | Leave the microSD slot empty |
| HC-SR04 ECHO | GPIO2 through a 1 kΩ / 2 kΩ divider | ECHO is 5 V: never connect it directly. GPIO2 is a boot strapping pin |
| HC-SR04 power | 5 V and GND | Share ground with the ESP32 |
| MPU6050 SDA, SCL | GPIO14, GPIO15 | Keep bus pull-ups at 3.3 V. GPIO15 is a boot strapping pin |
| Passive buzzer | NPN base on GPIO12 through about 1 kΩ, 10 kΩ to GND | GPIO12 must not be high at reset |
| Sensor ground | Common ESP32 and sensor ground | Check continuity with power off |
| MPU6050 power | Use the supply specified for the exact breakout | Verify supply, regulator, and SDA/SCL pull-up levels against its documentation |
| Motion in firmware | MPU6050, ±8 g and ±500 deg/s | Readings are uncalibrated and sent as null when the sensor does not answer |

Use a stable USB supply suitable for the ESP32-CAM-MB and account for Wi-Fi/camera current peaks. Do not connect 5 V logic to ESP32 GPIO. The wiring above is a proposal pending checks on the actual board and carrier. Range readings depend on surface angle, lighting, vibration, and mounting height. Treat distances as experimental sensor-to-surface readings.

1. Bring up the camera and serial log on the standalone board.
2. Power off, build the ECHO divider, check about 2 kΩ from GPIO2 to GND, and wire the HC-SR04.
3. Run `test_hcsr04` and compare stable samples on a hard, flat surface against a ruler. Compare mounting configurations before choosing thresholds.
4. Provision network and API settings. Test live device registration, phone GPS, a consented JPEG trigger, and unplug/reconnect behavior before walking with the unit.
5. Run `test_all` to check the connected hardware together. Confirm the MPU6050 module details and check its published readings.

The firmware targets 10 Hz with a 100 ms interval and batches up to 16 readings per request. HTTP and camera calls are synchronous, so acquisition can slow under weak connectivity. A finite buffer drops the oldest reading on overflow. NTP supplies UTC when available. Offline timing retains uptime and sequence, so observations can arrive without a location match.

References: [PlatformIO AI-Thinker board](https://docs.platformio.org/en/stable/boards/espressif32/esp32cam.html), [Espressif camera pin table](https://github.com/espressif/arduino-esp32/blob/master/libraries/ESP32/examples/Camera/CameraWebServer/camera_pins.h).
