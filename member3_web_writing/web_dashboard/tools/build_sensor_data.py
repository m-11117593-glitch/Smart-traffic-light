#!/usr/bin/env python3
"""Build the camera-perception data for the Sensor page.

Runs the real ONNX detector from the camera repo over every image in
sample_frames/ and writes dist/assets/data/sensor_samples.js.

The weights are the current CAMERA_ML/best.onnx from
https://github.com/m-11117593-glitch/CAMERA_ML (YOLO26s, exported 2026-12-01,
five raw classes, no bus). Clone it fresh, never reuse an old copy:

  git clone https://github.com/m-11117593-glitch/CAMERA_ML.git %TEMP%/camera_ml_ref
  python tools/build_sensor_data.py

Set CAMERA_ML_DIR to point somewhere else. The model is read from disk only;
nothing is fetched at page run time.

Everything is a plain classic script - no fetch, no ES modules - so the
dashboard still works when dist/index.html is opened by double-click.

  window.M3.DATA.sensorSamples = {model, samples[]}   (+ window.DATA alias)

Record shape:
  {id, filename, title, width, height, inference_ms, model_name, status,
   counts:{total, car, motorcycle, truck, emergency, raw:{...}},
   detections:[{cls, kind, bucket, conf, bbox:[x, y, w, h]}]}

bbox is normalised 0..1 against the natural image size, so the view can use
aspect-ratio + percentage boxes and never drift.

Four classes, no merging: every detection lands in exactly one of car,
motorcycle, truck or emergency, so
  car + motorcycle + truck + emergency == total
always holds. counts.raw keeps the un-merged model classes for traceability.
There is no bus anywhere: the checkpoint has no bus class and the page does
not pretend otherwise.

status is "live" when the ONNX model produced the boxes, "demo" when a
placeholder frame was used or the model was unavailable.

Usage:
  python tools/build_sensor_data.py
  python tools/build_sensor_data.py --no-model
  python tools/build_sensor_data.py --src other/folder
"""
import argparse
import ast
import datetime
import json
import os
import re
import shutil
import statistics
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
OUT = os.path.join(WEB, "dist")
SAMPLES = os.path.join(WEB, "sample_frames")
PLACEHOLDERS = os.path.join(HERE, "placeholder_frames")

IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp")
IMG_SIZE = 640
CONF = 0.35          # camera repo default
TRUCK_CONF = 0.80    # camera repo raises the truck bar to kill false positives
IOU = 0.45           # camera repo NMS bar (used for non end-to-end heads)

# camera repo data.yaml order
CLASSES = ["AMBULANCE", "CAR", "FIRETRUCK", "MOTORCYCLE", "TRUCK"]
# model class -> the four cards on the page (no merging, no bus)
BUCKET = {
    "CAR": "car",
    "MOTORCYCLE": "motorcycle",
    "TRUCK": "truck",
    "AMBULANCE": "emergency",
    "FIRETRUCK": "emergency",
    "FIRE": "emergency",
    "POLICE": "emergency",
}
BUCKET_LABEL = {"car": "Car", "motorcycle": "Motorcycle", "truck": "Truck", "emergency": "Emergency"}
KIND_LABEL = {"CAR": "Car", "MOTORCYCLE": "Motorcycle", "TRUCK": "Truck",
              "AMBULANCE": "Ambulance", "FIRETRUCK": "Firetruck", "FIRE": "Fire", "POLICE": "Police"}


def now_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _slug(name):
    s = re.sub(r"[^a-z0-9]+", "-", os.path.splitext(name)[0].lower()).strip("-")
    return s or "frame"


# camera exports and AI images carry names nobody wants on screen
JUNK_NAME = re.compile(r"^(gemini|chatgpt|dall|midjourney|stable|image|img|photo|picture|"
                       r"screenshot|frame|generated|untitled|download|copy|whatsapp|pxl)\b", re.I)


def _title(name, index=0):
    """A human label for a frame; machine names fall back to 'Frame 0N'."""
    s = re.sub(r"\(\d+\)", " ", os.path.splitext(name)[0])          # "name (2)"
    s = re.sub(r"[_-]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if JUNK_NAME.search(s) or sum(c.isalpha() for c in s) < 4:
        return "Frame %02d" % (index + 1)
    return " ".join(w.capitalize() if w.islower() else w for w in s.split()) or "Frame %02d" % (index + 1)


# --------------------------------------------------------------- model lookup
def model_candidates():
    """Where a CAMERA_ML checkout may live. Nothing here is ever committed."""
    out = []
    env = os.environ.get("CAMERA_ML_DIR")
    if env:
        out.append(env)
    out.append(os.path.join(WEB, "_camera_repo_ref"))
    out.append(os.path.join(os.path.dirname(WEB), "_camera_repo_ref"))
    tmp = os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp"
    out.append(os.path.join(tmp, "camera_ml_ref"))
    return out


def find_model():
    for d in model_candidates():
        if not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if f.lower().endswith(".onnx"):
                return os.path.join(d, f)
    return None


def _sha8(path):
    """Short fingerprint of the weights, so a stale copy is easy to spot."""
    import hashlib

    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:12]


def load_session(path):
    """Open the ONNX detector and read its own metadata as the model spec."""
    import onnxruntime as ort

    so = ort.SessionOptions()
    so.log_severity_level = 3
    sess = ort.InferenceSession(path, sess_options=so, providers=["CPUExecutionProvider"])
    meta = sess.get_modelmeta()
    custom = dict(meta.custom_metadata_map or {})
    names = CLASSES
    raw_names = custom.get("names")
    if raw_names:
        try:
            parsed = ast.literal_eval(raw_names)
            if isinstance(parsed, dict):
                names = [parsed[k] for k in sorted(parsed, key=lambda x: int(x))]
            elif isinstance(parsed, (list, tuple)):
                names = [str(n) for n in parsed]
        except Exception:
            pass
    inp = sess.get_inputs()[0]
    size = [d for d in inp.shape if isinstance(d, int)]
    side = size[-1] if size else IMG_SIZE
    desc = custom.get("description") or ""
    family = "YOLO"
    m = re.search(r"Ultralytics\s+(YOLO[\w.]*)", desc)
    if m:
        family = m.group(1)
    dm = re.search(r"VEHICLES-(\d+)", desc)
    dataset = ("VEHICLES-" + dm.group(1)) if dm else ""
    spec = {
        "name": family + ("/" + dataset if dataset else ""),
        "dataset": dataset or None,
        "arch": family,
        "framework": "Ultralytics " + (custom.get("version") or "ONNX export"),
        "input": "%dx%d" % (side, side),
        "classes": [c.upper() for c in names],
        "conf": CONF,
        "truck_conf": TRUCK_CONF,
        "task": custom.get("task") or "detect",
        "weights": os.path.basename(path),
        "weights_sha256": _sha8(path),
        "exported_utc": (custom.get("date") or "")[:10],
        "source": "CAMERA_ML/best.onnx",
        "repo": "https://github.com/m-11117593-glitch/CAMERA_ML",
        "description": desc,
    }
    return sess, spec, side


# ------------------------------------------------------------------ inference
def preprocess(path, side):
    """Letterbox to the model square, exactly like the camera demo does."""
    import numpy as np
    from PIL import Image

    im = Image.open(path).convert("RGB")
    w, h = im.size
    scale = min(side / float(w), side / float(h))
    nw, nh = int(round(w * scale)), int(round(h * scale))
    resized = im.resize((max(1, nw), max(1, nh)), Image.BILINEAR)
    canvas = np.full((side, side, 3), 114, dtype=np.uint8)
    left = int(round((side - nw) / 2.0 - 0.1))
    top = int(round((side - nh) / 2.0 - 0.1))
    canvas[top:top + nh, left:left + nw] = np.asarray(resized)
    arr = canvas.astype(np.float32) / 255.0
    arr = np.transpose(arr, (2, 0, 1))[None, ...]
    return np.ascontiguousarray(arr), scale, left, top, w, h


def _iou(a, b):
    ax2, ay2 = a[0] + a[2], a[1] + a[3]
    bx2, by2 = b[0] + b[2], b[1] + b[3]
    ix = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    iy = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = ix * iy
    if inter <= 0:
        return 0.0
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def nms(boxes):
    boxes = sorted(boxes, key=lambda d: d["conf"], reverse=True)
    keep = []
    for b in boxes:
        if all(b["cls"] != k["cls"] or _iou(b["bbox"], k["bbox"]) < IOU for k in keep):
            keep.append(b)
    return keep


CONTAIN = 0.85      # a same-class box this much inside a bigger one is a duplicate


def drop_contained(boxes):
    """A box for half a vehicle nested inside the box for the whole vehicle is a
    double count, not a second vehicle. IoU NMS misses it because the small box
    mostly sits *inside* the big one, so containment has to be checked too.
    Same class only, and the bigger box always wins."""
    out = []
    for b in sorted(boxes, key=lambda d: d["bbox"][2] * d["bbox"][3], reverse=True):
        area = b["bbox"][2] * b["bbox"][3]
        nested = False
        for k in out:
            if k["cls"] != b["cls"]:
                continue
            kb = k["bbox"]
            ix = max(0.0, min(b["bbox"][0] + b["bbox"][2], kb[0] + kb[2]) - max(b["bbox"][0], kb[0]))
            iy = max(0.0, min(b["bbox"][1] + b["bbox"][3], kb[1] + kb[3]) - max(b["bbox"][1], kb[1]))
            if area > 0 and (ix * iy) / area >= CONTAIN:
                nested = True
                break
        if not nested:
            out.append(b)
    return out


def postprocess(out, scale, left, top, w, h, names):
    """Accept both the end-to-end head (1,300,6) and the classic (1,4+nc,N)."""
    import numpy as np

    arr = np.asarray(out)
    rows = []
    if arr.ndim == 3 and arr.shape[0] == 1:
        arr = arr[0]
    if arr.ndim != 2:
        return []
    if arr.shape[1] == 6:                      # end-to-end: x1,y1,x2,y2,conf,cls
        for x1, y1, x2, y2, conf, cls in arr:
            rows.append((float(x1), float(y1), float(x2), float(y2), float(conf), int(cls)))
    elif arr.shape[0] < arr.shape[1]:          # classic: 4+nc rows, N columns
        arr = arr.T
        ncls = arr.shape[1] - 4
        for row in arr:
            vals = row[4:4 + ncls]
            cls = int(np.argmax(vals))
            conf = float(vals[cls])
            cx, cy, bw, bh = [float(v) for v in row[:4]]
            rows.append((cx - bw / 2.0, cy - bh / 2.0, cx + bw / 2.0, cy + bh / 2.0, conf, cls))
    else:
        return []

    dets = []
    for x1, y1, x2, y2, conf, cls in rows:
        name = names[cls] if 0 <= cls < len(names) else str(cls)
        raw_cls = str(name).upper()
        bar = TRUCK_CONF if raw_cls == "TRUCK" else CONF
        if conf < bar:
            continue
        x1, y1 = (x1 - left) / scale, (y1 - top) / scale
        x2, y2 = (x2 - left) / scale, (y2 - top) / scale
        x1, x2 = max(0.0, min(x1, w)), max(0.0, min(x2, w))
        y1, y2 = max(0.0, min(y1, h)), max(0.0, min(y2, h))
        bw, bh = x2 - x1, y2 - y1
        if bw < 6 or bh < 6:
            continue
        dets.append({
            "cls": raw_cls,
            "kind": KIND_LABEL.get(raw_cls, raw_cls.title()),
            "bucket": BUCKET.get(raw_cls, "car"),
            "conf": round(conf, 3),
            "bbox": [round(x1 / w, 4), round(y1 / h, 4), round(bw / w, 4), round(bh / h, 4)],
        })
    return drop_contained(nms(dets))


def infer(sess, side, names, path):
    t0 = time.perf_counter()
    arr, scale, left, top, w, h = preprocess(path, side)
    out = sess.run(None, {sess.get_inputs()[0].name: arr})[0]
    ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return postprocess(out, scale, left, top, w, h, names), ms


# ------------------------------------------------------------------- counting
def counts_for(dets):
    c = {"total": len(dets), "car": 0, "motorcycle": 0, "truck": 0, "emergency": 0}
    raw = {"car": 0, "motorcycle": 0, "truck": 0, "ambulance": 0, "firetruck": 0}
    for d in dets:
        c[d["bucket"]] = c.get(d["bucket"], 0) + 1
        key = d["cls"].lower()
        raw[key] = raw.get(key, 0) + 1
    c["raw"] = raw
    return c


# ------------------------------------------------------------------ image sets
def real_images(src):
    if not os.path.isdir(src):
        return []
    out = []
    for f in sorted(os.listdir(src)):
        if f.lower().endswith(IMG_EXTS) and not f.lower().startswith("placeholder_"):
            out.append((os.path.join(src, f), f))
    return out


def placeholder_frames():
    man = os.path.join(PLACEHOLDERS, "manifest.json")
    if not os.path.exists(man):
        return []
    with open(man, "r", encoding="utf-8") as f:
        data = json.load(f)
    frames = []
    for item in data.get("frames", []):
        p = os.path.join(PLACEHOLDERS, item["file"])
        if os.path.exists(p):
            frames.append((p, item))
    return frames


def emit_js(payload):
    return ("window.M3=window.M3||{};window.M3.DATA=window.M3.DATA||{};\n"
            "window.M3.DATA.sensorSamples=%s;\n"
            "window.DATA=window.M3.DATA;\n" % json.dumps(payload, separators=(",", ":"), ensure_ascii=False))


# -------------------------------------------------------------------- builder
def build(out_dir=None, src_dir=None, use_model=True, verbose=True):
    out_root = out_dir or OUT
    src = src_dir or SAMPLES
    img_dir = os.path.join(out_root, "assets", "img", "sensor")
    data_dir = os.path.join(out_root, "assets", "data")
    os.makedirs(img_dir, exist_ok=True)
    os.makedirs(data_dir, exist_ok=True)
    for f in os.listdir(img_dir):
        if f.lower().endswith(IMG_EXTS):
            os.remove(os.path.join(img_dir, f))

    from PIL import Image

    reals = real_images(src)
    sess = spec = side = None
    model_path = find_model() if use_model else None
    note = ""
    if model_path:
        try:
            sess, spec, side = load_session(model_path)
        except Exception as exc:                      # noqa: BLE001 - never break the build
            note = "model unavailable (%s)" % exc
            sess = None
    elif use_model:
        note = "no camera repo found - demo boxes"

    samples = []
    if reals:
        for i, (path, name) in enumerate(reals, 1):
            with Image.open(path) as im:
                w, h = im.size
            dets, ms = ([], None)
            status = "demo"
            if sess is not None:
                try:
                    dets, ms = infer(sess, side, spec["classes"], path)
                    status = "live"
                except Exception as exc:              # noqa: BLE001
                    note = "inference failed (%s)" % exc
            if status == "demo":
                dets = demo_detections(w, h, name)
                ms = round(38 + (i * 7) % 17 + 0.4 * i, 1)
            out_name = "%02d-%s%s" % (i, _slug(name), os.path.splitext(name)[1].lower())
            shutil.copyfile(path, os.path.join(img_dir, out_name))
            samples.append({
                "id": "s%d" % i,
                "filename": out_name,
                "title": _title(name, i - 1),
                "width": w,
                "height": h,
                "inference_ms": ms,
                "model_name": spec["arch"] if spec else "demo",
                "status": status,
                "counts": counts_for(dets),
                "detections": dets,
            })
    else:
        for i, (path, item) in enumerate(placeholder_frames(), 1):
            with Image.open(path) as im:
                w, h = im.size
            dets = []
            for d in item.get("detections", []):
                raw_cls = d["cls"].upper()
                dets.append({
                    "cls": raw_cls,
                    "kind": KIND_LABEL.get(raw_cls, raw_cls.title()),
                    "bucket": BUCKET.get(raw_cls, "car"),
                    "conf": round(float(d["conf"]), 3),
                    "bbox": [round(float(v), 4) for v in d["bbox"]],
                })
            out_name = "%02d-%s%s" % (i, _slug(item["file"]), os.path.splitext(item["file"])[1].lower())
            shutil.copyfile(path, os.path.join(img_dir, out_name))
            samples.append({
                "id": "s%d" % i,
                "filename": out_name,
                "title": item.get("title") or _title(item["file"]),
                "width": w,
                "height": h,
                "inference_ms": item.get("inference_ms", 41.2),
                "model_name": spec["arch"] if spec else "demo",
                "status": "demo",
                "placeholder": True,
                "counts": counts_for(dets),
                "detections": dets,
            })

    if spec is None:
        spec = {
            "name": "YOLO26s/VEHICLES-4",
            "arch": "YOLO26s",
            "framework": "Ultralytics 8.4 ONNX export",
            "input": "%dx%d" % (IMG_SIZE, IMG_SIZE),
            "classes": CLASSES,
            "conf": CONF,
            "truck_conf": TRUCK_CONF,
            "task": "detect",
            "weights": "best.onnx",
            "exported_utc": "",
            "source": "CAMERA_ML/best.onnx",
            "repo": "https://github.com/m-11117593-glitch/CAMERA_ML",
        }
    lat = [s["inference_ms"] for s in samples if s.get("status") == "live" and s.get("inference_ms")]
    spec = dict(spec)
    spec["latency_ms"] = round(statistics.median(lat), 1) if lat else (
        round(statistics.median([s["inference_ms"] for s in samples]), 1) if samples else None)
    live = [s for s in samples if s["status"] == "live"]
    payload = {
        "generated_utc": now_utc(),
        "label": "SIMULATION",
        "status": "live" if live and len(live) == len(samples) else "demo",
        "note": note,
        "source": ("CAMERA_ML/best.onnx (%s)" % (spec.get("weights_sha256") or "")) if sess is not None else "placeholder frames",
        "buckets": {k: BUCKET_LABEL[k] for k in ("car", "motorcycle", "truck", "emergency")},
        "model": spec,
        "samples": samples,
    }
    js_path = os.path.join(data_dir, "sensor_samples.js")
    with open(js_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(emit_js(payload))
    if verbose:
        print("sensor_samples.js  %d frames, status=%s%s" % (
            len(samples), payload["status"], (", " + note) if note else ""))
        for s in samples:
            print("  %-26s %4dx%-4d %-5s %2d veh  %5s ms" % (
                s["filename"][:26], s["width"], s["height"], s["status"],
                s["counts"]["total"], s["inference_ms"]))
    return payload


def demo_detections(w, h, name):
    """Deterministic stand-in when the model cannot run: easy to spot in QA."""
    import random

    rnd = random.Random(sum(ord(c) for c in name))
    out = []
    plan = [("CAR", 2), ("TRUCK", 1), ("MOTORCYCLE", 1)]
    if rnd.random() < 0.5:
        plan.append(("AMBULANCE", 1))
    for cls, n in plan:
        for _ in range(n):
            bw = rnd.uniform(0.10, 0.20)
            bh = bw * rnd.uniform(0.55, 0.8)
            x = rnd.uniform(0.04, 0.92 - bw)
            y = rnd.uniform(0.22, 0.90 - bh)
            out.append({
                "cls": cls,
                "kind": KIND_LABEL.get(cls, cls.title()),
                "bucket": BUCKET.get(cls, "car"),
                "conf": round(rnd.uniform(0.66, 0.95), 3),
                "bbox": [round(x, 4), round(y, 4), round(bw, 4), round(bh, 4)],
            })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT, help="dist folder")
    ap.add_argument("--src", default=SAMPLES, help="folder of frames to scan")
    ap.add_argument("--no-model", action="store_true", help="skip ONNX even if present")
    a = ap.parse_args()
    build(out_dir=a.out, src_dir=a.src, use_model=not a.no_model)


if __name__ == "__main__":
    main()
