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

### VL53L1X distance sensor test

Wire the sensor as listed in [Hardware](../../docs/HARDWARE.md) (SDA on GPIO13, SCL on GPIO14, common ground). Check the supply voltage for your carrier board, and connect it with the power off. Aim it at a flat, matte surface 100-600 mm away.

```sh
pio test -e esp32cam -f test_vl53l1x --without-testing
pio device monitor
```

Press reset after the monitor opens. The test checks for a reply at I²C address `0x29`, the model ID, driver setup, and 20 samples, of which at least 15 must be valid and within 30-1300 mm. Later checks are ignored when an earlier step fails. It does not check accuracy, so compare the live readings that follow against a ruler.

### MPU6050 motion sensor test

The test uses the I²C pins set in `include/config.h`, so the MPU6050 can share the bus with the VL53L1X: connect SDA to SDA, SCL to SCL, and use a common ground. Check the supply voltage for your breakout, keep SDA and SCL at 3.3 V logic, and wire with the power off.

```sh
pio test -e esp32cam -f test_mpu6050 --without-testing
pio device monitor
```

Press reset after the monitor opens and keep the board still until the results print. The test checks for a reply at `0x68` or `0x69`, a chip ID of `0x68`, configuration, and 50 resting samples. Those must not all be identical, mean acceleration must be within 1.5 m/s² of gravity, and each mean gyro axis within 0.40 rad/s of zero. It does not calibrate the sensor or check accuracy. Tilt and rotate the board during the live readings that follow. This test does not enable motion data in the main firmware.

If automatic uploading fails, consult the MB board manual for BOOT/GPIO0 and reset sequencing. Disconnect boot straps after flashing and reset into normal mode. Watch serial logs for the IP, sensor status, I²C addresses, session changes, and HTTP status.

Start a Live scan in the phone UI with the matching device ID. GPS and event-triggered device pictures require explicit permission or opt-in. Aim the camera at the surface and keep faces and license plates out of frame. There is no embedded GPS or enabled motion driver. See [Hardware](../../docs/HARDWARE.md) for bench checks.
