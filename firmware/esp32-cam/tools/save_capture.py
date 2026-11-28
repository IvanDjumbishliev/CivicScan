"""Save the OV3660 test JPEG streamed by test/test_ov3660/test_capture.cpp.

Usage:
    python save_capture.py COM5 [output.jpg] [--no-open]

Requires pyserial (pip install pyserial). Run it while the test is starting,
or press the ESP32-CAM reset button after it starts listening.
"""

import os
import sys

import serial

BEGIN = b"CAMERA_TEST_JPEG_BEGIN "
TIMEOUT_S = 60


def read_capture(port: str) -> bytes:
    link = serial.Serial()
    link.port, link.baudrate, link.timeout = port, 115200, TIMEOUT_S
    # Keep DTR/RTS low so opening the port does not hold the board in reset.
    link.dtr = False
    link.rts = False
    link.open()
    with link:
        print("Listening. Press RST on the board to run the capture...")
        if not link.read_until(BEGIN):
            raise SystemExit("Timed out waiting for the test to start.")
        header = link.read_until(b"\n")
        length = int(header.strip())
        data = link.read(length)
        if len(data) != length:
            raise SystemExit(f"Short read: expected {length} bytes, got {len(data)}.")
        tail = link.read_until(b"CAMERA_TEST_JPEG_END")
        if not tail.endswith(b"CAMERA_TEST_JPEG_END"):
            raise SystemExit("Missing end marker; the frame may be corrupt.")
    if data[:2] != b"\xff\xd8" or data[-2:] != b"\xff\xd9":
        raise SystemExit("Received data is not a complete JPEG.")
    return data


def main(argv: list[str]) -> int:
    args = [a for a in argv if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 2
    port = args[0]
    out = args[1] if len(args) > 1 else "ov3660_capture.jpg"
    data = read_capture(port)
    with open(out, "wb") as f:
        f.write(data)
    print(f"Saved {len(data)} bytes to {os.path.abspath(out)}")
    if "--no-open" not in argv and os.name == "nt":
        os.startfile(os.path.abspath(out))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
