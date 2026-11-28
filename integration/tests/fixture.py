"""Generate an entirely synthetic Android-shaped ZIP."""

from pathlib import Path
import sys
from zipfile import ZipFile

START = 1_795_820_000_000
BASE = START * 1_000_000
MOTION_HEADER = "time,seconds_elapsed,z,y,x"
LOCATION_HEADER = ("time,seconds_elapsed,mslAltitudeAccuracy,bearingAccuracy,speedAccuracy,verticalAccuracy,"
                   "horizontalAccuracy,speed,altitudeAboveMeanSeaLevel,bearing,altitude,longitude,latitude")


def write_fixture(path, overrides=None):
    files = {
        "Metadata.csv": f"platform,recording epoch time,standardisation,device id,device name\nandroid,{START},false,synthetic-private-id,synthetic-private-name\n",
        "Accelerometer.csv": f"{MOTION_HEADER}\n{BASE + 999_999},0,0.3,0.2,0.1\n{BASE + 41_000_000},0.041,0.6,0.5,0.4\n{BASE + 159_000_000},0.159,0.9,0.8,0.7\n",
        "Gravity.csv": f"{MOTION_HEADER}\n{BASE},0,9.8,0,0\n",
        "TotalAcceleration.csv": f"{MOTION_HEADER}\n{BASE},0,9.9,0.2,0.1\n",
        "Gyroscope.csv": f"{MOTION_HEADER}\n{BASE},0,0.3,0.2,0.1\n",
        "Location.csv": f"{LOCATION_HEADER}\n{BASE - 1},-0.000000001,1,1,1,1,1,0,10,0,11,-45,-30\n{BASE + 200_000_000},0.2,1,1,1,1,40,0,10,0,11,45,30\n{BASE + 1_500_000_000},1.5,1,1,1,1,6,0,10,0,11,46,31\n",
        "Orientation.csv": f"time,seconds_elapsed,qx,qy,qz,qw\n{BASE + 2_700_000_000},2.7,0,0,0,1\n",
        "Annotation.csv": "",
    }
    files.update(overrides or {})
    with ZipFile(path, "w") as archive:
        for name, content in files.items():
            if content is not None:
                archive.writestr(f"synthetic-folder/{name}", content)


if __name__ == "__main__":
    path = Path(sys.argv[1])
    path.parent.mkdir(parents=True, exist_ok=True)
    write_fixture(path)
