# Vendored libraries

Downloaded once, pinned, and served from this folder so the dashboard works
offline and on `file://` with no CDN or network access.

| file | version | license | bytes | sha256 |
|---|---|---|---|---|
| `three.min.js` | three.js **r147** (0.147.0) | MIT | 607,784 | `F34446BF875B5FB0DCD93819FFE1D9E182D46634EE855F5D904C6C4AC7CDBC95` |
| `gsap.min.js` | GSAP **3.12.5** | GreenSock standard "no charge" license | 72,214 | `28033E449A31EB3CC396E5BE8B13B63152BF03094288FB5867034321927BCE087` |

Source: `https://unpkg.com/three@0.147.0/build/three.min.js` and
`https://unpkg.com/gsap@3.12.5/dist/gsap.min.js`.

Why these versions:

- **three r147** is the last release that still ships a classic UMD `three.min.js`.
  Every later release is ESM-only, which would break the no-modules rule and
  `file://` loading.
- **GSAP 3.12.5** is a plain classic script with no imports, and its standard
  license covers this non-commercial challenge entry.

Verify a copy with:

```powershell
Get-FileHash assets/vendor/three.min.js -Algorithm SHA256
```

GSAP is optional at runtime: `ui/counters.js` falls back to a
`requestAnimationFrame` count-up when `window.gsap` is missing.

## Browser inference: onnxruntime-web + CAMERA_ML weights

Served over `http(s)` the sensor page runs the real CAMERA_ML model in the
browser. Opened from `file://` it falls back to the canvas preview detector,
because browsers block wasm and the 18 MB weight fetch there.

| file | version | license | bytes | sha256 |
|---|---|---|---|---|
| `ort/ort.wasm.min.js` | onnxruntime-web **1.31.1** (wasm build) | MIT | 53,796 | `B8A78C408C40DA65FDC8BA0846F7B2948E92A4C6D6B23CC8E4165E428AD95443` |
| `ort/ort-wasm-simd-threaded.mjs` | onnxruntime-web **1.31.1** | MIT | 24,738 | `30ED0B5CD1182EDE931FEA448AFB567D4DC705EC957AF09F108A2BE5F770DAC3` |
| `ort/ort-wasm-simd-threaded.wasm` | onnxruntime-web **1.31.1** | MIT | 14,848,852 | `4B884C203B0FA48D057BE3332C65513FF85AA3C5BDDD6946ACC0FAB7ECDA001D` |
| `../models/vehicles4-fp16.onnx` | CAMERA_ML `best.onnx` @ `b582529`, FP16 | team model weights | 19,156,818 | `B72B44F3AD2D156D50EBEBBA3BAFD958443B57D5CE3EF58D3405A365A41898FD` |

Source: `npm pack onnxruntime-web@1.31.1` (files copied from `package/dist/`)
and `https://github.com/m-11117593-glitch/CAMERA_ML`.

- **`ort.wasm.min.js`** is the CPU-only build and loads the 14 MB `.wasm`.
  `ort.min.js` would pull the 28 MB jsep/WebGPU binary instead.
- **FP16** keeps all 5 raw classes and the detection confidences (INT8
  dynamic quantization dropped the firetruck and truck boxes). 19 MB sits
  under Cloudflare's 25 MB per-file limit; the fp32 export is 36 MB.
- The loader resolves `ort.env.wasm.wasmPaths` from `document.baseURI`, so
  the site still works from a sub-path deploy.

Verify a copy with:

```powershell
Get-FileHash assets/models/vehicles4-fp16.onnx -Algorithm SHA256
```
