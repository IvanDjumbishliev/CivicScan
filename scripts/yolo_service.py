#!/usr/bin/env python3
"""Local YOLO detector for CivicScan. Listens on 127.0.0.1 only.

POST /detect with a JPEG body (Content-Type: image/jpeg) returns JSON detections:
  {"elapsedMs": 612.3, "imageWidthPx": 640, "imageHeightPx": 480,
   "detections": [{"model": "pothole", "class": "pothole", "confidence": 0.62,
                   "boxNormalized": [x1, y1, x2, y2]}]}
Tactile detections also carry "polygonNormalized": [[x, y], ...], the segmentation outline.
model is "pothole" (dronefreak/rdd2022-yolov8m, pothole class only) or "tactile"
(GuideTWSI yolo11n_tactile, class "braille"). Detections down to MIN_CONF are returned;
CivicScan applies its own thresholds. Models load once at startup and run on the CPU by default.

Run: ~/yolo/.venv/bin/python scripts/yolo_service.py   (env: YOLO_WEIGHTS_DIR, YOLO_PORT, YOLO_DEVICE, YOLO_THREADS)
Prototype screening only: scores are uncalibrated and not a safety system.
"""
import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np
import torch
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from ultralytics import YOLO

WEIGHTS = Path(os.environ.get("YOLO_WEIGHTS_DIR", Path.home() / "yolo" / "weights"))
DEVICE = os.environ.get("YOLO_DEVICE", "cpu")
PORT = int(os.environ.get("YOLO_PORT", "8765"))
MIN_CONF = 0.25
MAX_BYTES = 8 * 1024 * 1024
POTHOLE_CLASS = 3  # rdd2022: 0 longitudinal, 1 transverse, 2 alligator, 3 pothole

torch.set_num_threads(int(os.environ.get("YOLO_THREADS", "4")))
MODELS = {
    "pothole": (YOLO(str(WEIGHTS / "rdd2022-yolov8m.pt")), [POTHOLE_CLASS]),
    "tactile": (YOLO(str(WEIGHTS / "yolo11n_tactile.pt")), None),
}
_lock = threading.Lock()
_warm = np.zeros((480, 640, 3), dtype=np.uint8)
for _model, _classes in MODELS.values():
    _model.predict(_warm, device=DEVICE, verbose=False, classes=_classes)

def simplify(outline, max_points=120):
    """Segmentation outline (normalized x, y) reduced to at most max_points vertices, or None."""
    if outline is None or len(outline) < 3:
        return None
    points = np.asarray(outline, dtype=np.float32).reshape(-1, 1, 2)
    epsilon = 0.002
    while len(points) > max_points:
        points = cv2.approxPolyDP(points, epsilon, True)
        epsilon *= 1.6
    if len(points) < 3:
        return None
    return [[round(min(1.0, max(0.0, float(x))), 4), round(min(1.0, max(0.0, float(y))), 4)] for x, y in points.reshape(-1, 2)]


app = FastAPI(title="CivicScan YOLO", docs_url=None, redoc_url=None)


@app.get("/health")
def health() -> dict:
    return {"ok": True, "device": DEVICE, "models": list(MODELS)}


@app.post("/detect")
async def detect(request: Request) -> dict:
    body = await request.body()
    if not body or len(body) > MAX_BYTES:
        raise HTTPException(413 if body else 400, "Send one JPEG of at most 8 MB.")
    image = cv2.imdecode(np.frombuffer(body, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise HTTPException(400, "The body is not a decodable image.")
    height, width = image.shape[:2]
    detections = []
    started = time.perf_counter()
    with _lock:  # one inference at a time keeps memory and CPU use predictable
        for name, (model, classes) in MODELS.items():
            result = model.predict(image, device=DEVICE, conf=MIN_CONF, verbose=False, classes=classes)[0]
            outlines = result.masks.xyn if result.masks is not None else [None] * len(result.boxes)
            for cls, conf, box, outline in zip(result.boxes.cls.tolist(), result.boxes.conf.tolist(), result.boxes.xyxyn.tolist(), outlines):
                detection = {
                    "model": name,
                    "class": model.names[int(cls)],
                    "confidence": round(float(conf), 3),
                    "boxNormalized": [round(min(1.0, max(0.0, v)), 4) for v in box],
                }
                polygon = simplify(outline)
                if polygon:
                    detection["polygonNormalized"] = polygon
                detections.append(detection)
    elapsed = (time.perf_counter() - started) * 1000
    return {"elapsedMs": round(elapsed, 1), "imageWidthPx": width, "imageHeightPx": height, "detections": detections}


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="info")
