# Local YOLO detectors (prototype)

Optional. With `CIVICSCAN_YOLO_URL` set, live photo analysis also asks a local YOLO service for:

1. **Potholes**: [dronefreak/rdd2022-yolov8m](https://huggingface.co/dronefreak/rdd2022-yolov8m), pothole class only, threshold 0.5.
2. **Tactile paving**: [GuideTWSI](https://github.com/DARoSLab/GuideTWSI) `yolo11n_tactile.pt`, threshold 0.75. Test output only: it is written into the analysis text and never creates a report.

Detection of broken, missing or blocked tactile paving is **not implemented**; the analysis text says "unavailable".

## How results combine (`lib/analysis/yolo.ts`)

- A YOLO pothole ≥ 0.5 gives `detected=true`, category `pothole`. Confidence is capped at 0.85. If Ollama answered, its explanation is kept.
- If tactile paving is recognised and YOLO found no pothole, no report is created from Ollama or the heuristic, whatever category they chose. In testing, Ollama called intact tactile studs an "accessibility obstacle". Real damage or obstacles on tactile paving must be reported manually.
- A pothole box lying mostly on recognised tactile paving is ignored.
- If the YOLO service fails or times out, Ollama or the heuristic answers. The explanation then says the YOLO check was unavailable, so a "no defect" result is never claimed from a failed check.
- The existing rule is unchanged: only `detected=true` with confidence ≥ 0.5 creates a report, and every report stays pending for human review.

## Setup (once)

The Python environment and the weights live outside the repo, in `~/yolo`:

```bash
mkdir -p ~/yolo/weights && cd ~/yolo
python3 -m venv .venv
.venv/bin/pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install ultralytics huggingface_hub fastapi uvicorn
.venv/bin/python -c "from huggingface_hub import hf_hub_download; import shutil; shutil.copy(hf_hub_download('dronefreak/rdd2022-yolov8m','best.pt'),'weights/rdd2022-yolov8m.pt')"
curl -L -o weights/yolo11n_tactile.pt https://github.com/DARoSLab/GuideTWSI/raw/master/model_weights/yolo11n_tactile.pt
```

## Map overlay: yellow line = tactile paving

When YOLO recognises tactile paving (≥ 0.75) on a photo that has a GPS match, the analyze command stores a tactile sighting (database kind `tactile`: time, position, confidence). This happens even though no report is created. `GET /api/tactile?mode=live|demo` returns the sightings. The dashboard map draws a yellow line through consecutive sightings from the same scan session that are at most 60 m apart, and a short yellow mark for a lone sighting (`components/map/trails.ts`).

- It means "the AI saw tactile paving here", not "the paving is intact". Damage detection is not implemented.
- Lines are straight between GPS fixes. Photos are triggered by distance changes, so gaps are expected.
- The schema lives in `lib/analysis/tactile.ts`, outside `lib/contracts`. It is a proposed addition to agree with the team before merging.

## Run as a systemd user unit (like civic-ollama)

```bash
systemd-run --user --unit=civic-yolo \
  -p WorkingDirectory=$HOME/Hackathons/LiberHack \
  -E YOLO_WEIGHTS_DIR=$HOME/yolo/weights -E YOLO_PORT=8765 -E YOLO_DEVICE=cpu -E YOLO_THREADS=4 \
  $HOME/yolo/.venv/bin/python scripts/yolo_service.py

systemctl --user status civic-yolo          # running?
journalctl --user -u civic-yolo -f          # logs
curl -s 127.0.0.1:8765/health               # {"ok":true,...}
systemctl --user stop civic-yolo            # stop
```

The service binds to 127.0.0.1 only. Under memory pressure the first start can take a minute. Then set this in `.env.local` and restart the app:

```
CIVICSCAN_YOLO_URL=http://127.0.0.1:8765
CIVICSCAN_YOLO_TIMEOUT_MS=15000
```

Try it directly: `curl -s -H 'Content-Type: image/jpeg' --data-binary @photo.jpg 127.0.0.1:8765/detect`.

It runs on the CPU (about 0.7 s per photo for both models on this laptop). The GTX 1060 is left to Ollama, which already uses most of its 6 GB.

## Limits (say this in the demo)

- Prototype screening, not a safety system for blind or low-vision people. Scores are uncalibrated.
- The pothole model was trained on dashcam road views. In our test it found 1 of 7 real close-up pothole photos, often labelling holes as cracks instead. A miss means nothing.
- The tactile model also fired on a hand (0.70), which is why its threshold is 0.75.
- ESP32 photos are triggered by distance changes, not continuous video, so some damage is never photographed.

## Licences

The pothole model is AGPL-3.0 (dataset CC BY-SA 4.0), Ultralytics is AGPL-3.0, and GuideTWSI is MIT with no dataset licence stated.
That is fine for a hackathon demo; a public or commercial deployment would need a licence review first.
