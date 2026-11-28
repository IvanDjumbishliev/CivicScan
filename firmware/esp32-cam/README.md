# ESP32-CAM firmware

Use PlatformIO Core with USB serial access. The environment targets the AI-Thinker `esp32cam` board via the Arduino framework.

```sh
cp include/secrets.example.h include/secrets.h
pio run
pio run -t upload
pio device monitor
```

Set the Wi-Fi SSID, password, API base URL without a trailing slash, device ID, and the same live token as `CIVICSCAN_DEVICE_TOKEN` on the server. Use an accessible LAN address, not `localhost` on the ESP32. For HTTPS, supply the trusted root CA as a PEM C string, for example a raw string literal. Keep the secrets header local.

### OV3660 camera image test

This on-device test checks that the sensor is an OV3660, captures one SVGA JPEG, and streams it over serial. The MB adapter used here does not reset the board for the test runner, so upload without running the runner:

```sh
pio test -e esp32cam -f test_ov3660 --without-testing
python tools/save_capture.py COM3
```

Replace `COM3` with the board's port. Close any serial monitor, start the script, then press reset. The script saves `ov3660_capture.jpg` in the current directory and opens it on Windows. Use `--no-open` to skip opening. Requires `pip install pyserial`.

### VL53L1X distance sensor test (legacy)

The firmware now uses the HC-SR04. This test remains for checking a VL53L1X module.

Wire the sensor as listed in [Hardware](../../docs/HARDWARE.md) (SDA and SCL on the pins set in `include/config.h`, common ground). Check the supply voltage for your carrier board, and connect it with the power off. Aim it at a flat, matte surface 100-1000 mm away. The sensor runs in long distance mode with a 50 ms timing budget. To check range beyond a metre, move the surface farther during the live readings.

```sh
pio test -e esp32cam -f test_vl53l1x --without-testing
pio device monitor
```

Press reset after the monitor opens. The test checks for a reply at I²C address `0x29`, the model ID, driver setup, and 20 samples, of which at least 15 must be valid and within 30-4000 mm. Later checks are ignored when an earlier step fails. It does not check accuracy, so compare the live readings that follow against a ruler.

### MPU6050 motion sensor test

The test uses the I²C pins set in `include/config.h`, so connect the MPU6050 SDA and SCL to those pins, and use a common ground. Check the supply voltage for your breakout, keep SDA and SCL at 3.3 V logic, and wire with the power off.

```sh
pio test -e esp32cam -f test_mpu6050 --without-testing
pio device monitor
```

Press reset after the monitor opens and keep the board still until the results print. The test checks for a reply at `0x68` or `0x69`, a chip ID of `0x68`, configuration, and 50 resting samples. Those must not all be identical, mean acceleration must be within 1.5 m/s² of gravity, and each mean gyro axis within 0.40 rad/s of zero. It does not calibrate the sensor or check accuracy. Tilt and rotate the board during the live readings that follow. The main firmware has its own driver in `src/mpu6050.cpp`, using wider ranges (±8 g and ±500 deg/s).

### Proximity buzzer test

The test beeps louder as a target gets closer to the HC-SR04: silent at 600 mm or more, loudest at 50 mm or less. Wire the sensor as described in the HC-SR04 section. It drives a passive buzzer with a 2700 Hz PWM tone and sets loudness by duty cycle, from about 2% up to a 10% cap. Range, volume, and pitch are set in `include/proximity_buzzer.h`. Wire with the power off:

| Part | Connection |
| --- | --- |
| NPN base | GPIO12 through about 1 kΩ |
| Base pull-down | about 10 kΩ from base to GND |
| NPN emitter | GND, shared with the ESP32 |
| NPN collector | Buzzer negative terminal |
| Buzzer positive | A supply matching the buzzer's rating |
| Diode (magnetic buzzer) | Across the buzzer, stripe (cathode) to the positive side |

Check the transistor's pinout in its datasheet, and that its current rating covers the buzzer. GPIO12 is a boot strapping pin: it must not be high at reset, so add no pull-up to it. Do not drive the buzzer directly from the pin.

```sh
pio test -e esp32cam -f test_buzzer --without-testing
pio device monitor
```

Press reset after the monitor opens. The automated checks cover the loudness mapping, PWM setup, and sensor startup. They cannot hear the buzzer: listen for four rising beeps, then move a target toward the sensor.

### HC-SR04 ultrasonic sensor test

The firmware's distance sensor. Wire with the power off:

| HC-SR04 | Connection |
| --- | --- |
| VCC | 5 V |
| GND | GND, shared with the ESP32 |
| TRIG | GPIO13 |
| ECHO | 1 kΩ resistor to GPIO2, plus 2 kΩ from GPIO2 to GND |

Never connect ECHO straight to GPIO2: it is a 5 V signal, and the divider lowers it to about 3.3 V. GPIO2 is a boot strapping pin and is also used by the microSD slot, so leave the slot empty. If upload or boot fails, power off, disconnect the GPIO2 wire, and try again.

```sh
pio test -e esp32cam -f test_hcsr04 --without-testing
pio device monitor
```

Press reset after the monitor opens. Face a large, hard, flat surface 100-1000 mm away. The test checks the distance conversion, that ECHO idles low, that the sensor replies, and that at least 15 of 20 samples are within 20-4000 mm. It does not check accuracy, so compare the live readings against a ruler. The conversion assumes air at about 20 °C.

### All hardware together

Checks the OV3660, HC-SR04, MPU6050, and buzzer one at a time, then runs them together for 15 seconds, using the wiring above.

```sh
pio test -e esp32cam -f test_all --without-testing
pio device monitor
```

Press reset after the monitor opens. Keep the board still and face a flat surface 100-500 mm away until the results print. A missing part fails its own check, and the others still run. The combined check passes only if every part started, no camera frame or motion read failed, and at least 70% of distance readings were valid. Listen for the buzzer yourself. The test does not exercise Wi-Fi or save an image; use the OV3660 test to view one.

If automatic uploading fails, consult the MB board manual for BOOT/GPIO0 and reset sequencing. Disconnect boot straps after flashing and reset into normal mode. Watch serial logs for the IP, sensor status, I²C addresses, session changes, and HTTP status.

Start a Live scan in the phone UI with the matching device ID. GPS and event-triggered device pictures require explicit permission or opt-in. Aim the camera at the surface and keep faces and license plates out of frame. There is no embedded GPS. The firmware publishes HC-SR04 distance and uncalibrated MPU6050 motion readings; a missing sensor's values are sent as null. It also drives the proximity buzzer, using the wiring and settings of the buzzer test. Ranging and the buzzer run in their own task, so they work without Wi-Fi or an active scan. See [Hardware](../../docs/HARDWARE.md) for bench checks.
