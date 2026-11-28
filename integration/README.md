# CivicScan integration toolkit

Run from the repository root with Python 3.10 or newer. The toolkit uses the standard library. Installation consists of checking Python. The app, backend, and ESP32 can stay offline.

```sh
python3 --version
python3 -m unittest discover -s integration/tests -v
```

## Android Sensor Logger recording

Keep the archive and private exports under the ignored `integration/local_data/` directory. The inspector prints counts and session timing. It omits GPS coordinates and identifying metadata.

```sh
mkdir -p integration/local_data
recording=integration/local_data/2026-11-28_01-14-30.zip
work=integration/local_data/verification

python3 -m integration.cli inspect "$recording"
python3 -m integration.cli import-phone "$recording" --out "$work/phone.json"
python3 -m integration.cli simulate --phone "$work/phone.json" --out "$work/hardware.json" --missing-imu
python3 -m integration.cli merge --phone "$work/phone.json" --hardware "$work/hardware.json" --out "$work/merged.json" > "$work/summary.json"
python3 -m integration.cli export "$work/merged.json" --format csv --out "$work/merged.csv"
```

Import assigns a new opaque session ID. Preserve the resulting phone JSON or pass the existing `--session-id` when re-importing the same recording for existing hardware data.

Label synthetic ZIP imports with `--synthetic`. Simulator output is always synthetic. The merged export marks observations containing synthetic input while each nested phone or hardware record keeps its own flag. Normalized phone exports keep precise location data, so keep those exports private along with the ZIP.

## Reproduce with the synthetic fixture

```sh
python3 -m integration.tests.fixture integration/out/synthetic.zip
python3 -m integration.cli inspect integration/out/synthetic.zip --synthetic
python3 -m integration.cli import-phone integration/out/synthetic.zip --synthetic --out integration/out/phone.json
python3 -m integration.cli simulate --phone integration/out/phone.json --out integration/out/hardware.json --missing-imu --drop-every 4 --duplicate-every 3 --reorder-window 4
python3 -m integration.cli merge --phone integration/out/phone.json --hardware integration/out/hardware.json --out integration/out/merged.json > integration/out/summary.json
python3 -m integration.cli export integration/out/merged.json --format csv --out integration/out/merged.csv
```

Set `--period-ms`, `--distance-mm`, `--noise-mm` and `--seed` to change simulator output. Fault flags count scheduled packet sequences starting at 1. `--reorder-window` reverses each delivered chunk without changing capture timestamps. Set `--gps-tolerance-ms`, `--acceleration-tolerance-ms` and `--gps-low-confidence-m` on merge to evaluate alternative matching thresholds. JSON is the complete exchange format. CSV is a flat view of merged observations.

- [Proposed version 1 contract](CONTRACT.md)
- [Integration test summary](INTEGRATION_TEST.md)
