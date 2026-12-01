"""Export the CAMERA_ML weights the browser can actually load.

The fp32 export is 36 MB, over the 25 MB per-file limit for the host. FP16
halves it to ~18 MB and keeps the detection boxes: INT8 dynamic quantization
drops the truck and firetruck boxes, so it is not used here.

    python tools/build_browser_model.py            # uses CAMERA_ML_DIR or the clones
    python tools/build_browser_model.py --weights path/to/best.onnx

Writes dist/assets/models/vehicles4-fp16.onnx. The dashboard loads it through
onnxruntime-web (assets/vendor/ort/) whenever the page is served over http(s).
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path

import onnx
from onnxruntime.transformers.float16 import convert_float_to_float16

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
DIST = WEB / "dist"
OUT = DIST / "assets" / "models" / "vehicles4-fp16.onnx"
LIMIT = 25 * 1024 * 1024


def find_weights():
    env = os.environ.get("CAMERA_ML_DIR")
    candidates = []
    if env:
        candidates.append(Path(env) / "best.onnx")
    candidates += [
        WEB / "_camera_repo_ref" / "best.onnx",
        WEB.parent / "_camera_repo_ref" / "best.onnx",
        Path(os.environ.get("TEMP", "/tmp")) / "camera_ml_ref" / "best.onnx",
        Path.home() / "CAMERA_ML" / "best.onnx",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description="Convert CAMERA_ML best.onnx to fp16 for the browser")
    ap.add_argument("--weights", type=Path, help="path to the fp32 best.onnx")
    args = ap.parse_args()

    src = args.weights or find_weights()
    if not src or not src.is_file():
        print("no best.onnx found - pass --weights or set CAMERA_ML_DIR")
        return 1

    print("source : %s (%.1f MB)" % (src, src.stat().st_size / 1048576))
    model = onnx.load(str(src))
    half = convert_float_to_float16(model, keep_io_types=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    onnx.save(half, str(OUT))

    size = OUT.stat().st_size
    print("written: %s (%.2f MB)" % (OUT.relative_to(DIST), size / 1048576))
    if size > LIMIT:
        print("still over the 25 MB per-file limit")
        return 1
    print("under the 25 MB limit - deployable")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
