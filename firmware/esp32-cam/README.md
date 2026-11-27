# ESP32-CAM firmware

Use PlatformIO Core with USB serial access. The environment targets the AI-Thinker `esp32cam` board via the Arduino framework.

```sh
cp include/secrets.example.h include/secrets.h
pio run
pio run -t upload
pio device monitor
```

Set the Wi-Fi SSID, password, API base URL without a trailing slash, device ID, and the same live token as `CIVICSCAN_DEVICE_TOKEN` on the server. Use an accessible LAN address, not `localhost` on the ESP32. For HTTPS, supply the trusted root CA as a PEM C string, for example a raw string literal. Keep the secrets header local.

If automatic uploading fails, consult the MB board manual for BOOT/GPIO0 and reset sequencing. Disconnect boot straps after flashing and reset into normal mode. Watch serial logs for the IP, sensor status, I²C addresses, session changes, and HTTP status.

Start a Live scan in the phone UI with the matching device ID. GPS and event-triggered device pictures require explicit permission or opt-in. Aim the camera at the surface and keep faces and license plates out of frame. There is no embedded GPS or enabled motion driver. See [Hardware](../../docs/HARDWARE.md) for bench checks.
