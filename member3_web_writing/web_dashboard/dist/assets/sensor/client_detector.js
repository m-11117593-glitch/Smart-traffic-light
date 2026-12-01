/* Sensor inference for the browser.
 *
 * Served over http(s) - local server or the deployed site - this runs the real
 * CAMERA_ML weights (vehicles4-fp16.onnx, YOLO26s / VEHICLES-4, 18 MB) through
 * onnxruntime-web. Every call is a fresh forward pass: no result, bitmap or
 * tensor is cached between runs.
 *
 * Opened straight from file:// the browser blocks wasm and the 18 MB weight
 * fetch, so the same call falls back to the canvas heuristic below and the
 * badge says "browser preview". Nothing else changes.
 *
 * Plain classic script, no modules, no CDN.
 *
 *   M3.clientDetector.detect(imgEl, blobOrNull, cb)
 *     cb(null, detections, "live" | "client_preview", {run, ms, model})
 *   M3.clientDetector.counts(detections)  -> {total, car, motorcycle, truck, emergency, raw}
 *   M3.clientDetector.warm()              -> start loading the weights now
 */
window.M3 = window.M3 || {};
(function (M) {
  "use strict";

  var IDLE = "Browser preview only - the CAMERA_ML model needs the page served over http or https.";
  var CLS = ["car", "motorcycle", "truck", "emergency"];
  var KIND = { car: "Car", motorcycle: "Motorcycle", truck: "Truck", emergency: "Emergency" };

  /* model class names coming back from an optional endpoint */
  var REMOTE_MAP = {
    car: "car", bus: "truck", truck: "truck", motorcycle: "motorcycle",
    bicycle: "motorcycle", ambulance: "emergency", firetruck: "emergency",
    fire: "emergency", police: "emergency"
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r4(v) { return Math.round(v * 10000) / 10000; }

  function now() {
    return (window.performance && window.performance.now) ? window.performance.now() : Date.now();
  }

  /* ------------------------------------------------- onnxruntime-web model */
  var MODEL_PATH = "assets/models/vehicles4-fp16.onnx";
  var ORT_PATH = "assets/vendor/ort/";
  /* the model's own class order - there is no bus class anywhere */
  var RAW = ["AMBULANCE", "CAR", "FIRETRUCK", "MOTORCYCLE", "TRUCK"];
  var BUCKET = {
    AMBULANCE: "emergency", CAR: "car", FIRETRUCK: "emergency",
    MOTORCYCLE: "motorcycle", TRUCK: "truck"
  };
  var CONF = 0.35, TRUCK_CONF = 0.80, SIDE = 640;
  var LABEL = "YOLO26s";

  var sessionP = null, loadState = "off";

  function abs(rel) { return new URL(rel, document.baseURI).href; }

  function configured() {
    if (M.INFERENCE_MODEL === false) return false;
    var p = window.location.protocol;
    if (p !== "http:" && p !== "https:") return false;
    return !!(window.ort && window.ort.InferenceSession && window.ort.Tensor);
  }

  function loadSession() {
    if (sessionP) return sessionP;
    if (!configured()) return Promise.reject(new Error("onnxruntime-web unavailable"));
    var ort = window.ort;
    ort.env.wasm.wasmPaths = abs(ORT_PATH);
    ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 1);
    try { ort.env.wasm.proxy = true; } catch (e) {}   /* keeps the page responsive */
    loadState = "loading";
    sessionP = ort.InferenceSession.create(abs(MODEL_PATH), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    }).then(function (s) {
      loadState = "ready";
      return s;
    }, function (e) {
      loadState = "failed";
      sessionP = null;
      if (window.console && console.warn) console.warn("CAMERA_ML weights unavailable, preview detector in use:", e);
      throw e;
    });
    return sessionP;
  }

  function preprocess(src) {
    var cv = document.createElement("canvas");
    cv.width = SIDE; cv.height = SIDE;
    var g = cv.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "rgb(114,114,114)";
    g.fillRect(0, 0, SIDE, SIDE);
    var nw = src.naturalWidth || src.width, nh = src.naturalHeight || src.height;
    if (!nw || !nh) throw new Error("image has no pixels");
    var sc = Math.min(SIDE / nw, SIDE / nh);
    var w = Math.max(1, Math.round(nw * sc)), h = Math.max(1, Math.round(nh * sc));
    var left = Math.round((SIDE - w) / 2), top = Math.round((SIDE - h) / 2);
    g.drawImage(src, left, top, w, h);
    var px = g.getImageData(0, 0, SIDE, SIDE).data;
    var area = SIDE * SIDE, buf = new Float32Array(3 * area);
    for (var i = 0; i < area; i++) {
      buf[i] = px[i * 4] / 255;
      buf[area + i] = px[i * 4 + 1] / 255;
      buf[2 * area + i] = px[i * 4 + 2] / 255;
    }
    return { buf: buf, left: left, top: top, w: w, h: h };
  }

  function decode(rows, pre) {
    var out = [], n = Math.floor(rows.length / 6);
    for (var i = 0; i < n; i++) {
      var o = i * 6;
      var name = RAW[Math.round(rows[o + 5])];
      var bucket = BUCKET[name];
      if (!bucket) continue;
      var conf = rows[o + 4];
      if (!(conf >= (bucket === "truck" ? TRUCK_CONF : CONF))) continue;
      var x = clamp((rows[o] - pre.left) / pre.w, 0, 1);
      var y = clamp((rows[o + 1] - pre.top) / pre.h, 0, 1);
      var x2 = clamp((rows[o + 2] - pre.left) / pre.w, 0, 1);
      var y2 = clamp((rows[o + 3] - pre.top) / pre.h, 0, 1);
      if (x2 - x <= 0.004 || y2 - y <= 0.004) continue;
      out.push({
        cls: name, kind: KIND[bucket], bucket: bucket, conf: conf,
        bbox: [r4(x), r4(y), r4(x2 - x), r4(y2 - y)]
      });
    }
    out.sort(function (a, b) { return b.conf - a.conf; });
    return out;
  }

  function decodeFresh(img, blob) {
    if (blob && window.createImageBitmap) {
      return window.createImageBitmap(blob).catch(function () { return img; });
    }
    return Promise.resolve(img);
  }

  /* one forward pass per call - the session is reused, the result never is */
  function runModel(src) {
    return loadSession().then(function (s) {
      var pre = preprocess(src);
      var tensor = new window.ort.Tensor("float32", pre.buf, [1, 3, SIDE, SIDE]);
      var t0 = now();
      return s.run({ images: tensor }).then(function (res) {
        var ms = Math.round((now() - t0) * 10) / 10;
        var out = res[Object.keys(res)[0]];
        return { dets: decode(out.data, pre), ms: ms };
      });
    });
  }

  /* ------------------------------------------------------------ remote hook */
  function endpointReady() {
    var ep = M.INFERENCE_ENDPOINT;
    if (!ep || typeof ep !== "string") return null;
    if (!/^https?:\/\//i.test(ep)) return null;
    var p = window.location.protocol;
    if (p !== "http:" && p !== "https:") return null;      /* file:// never posts */
    if (!window.fetch || !window.FormData) return null;
    return ep;
  }

  function normalizeRemote(data) {
    var rows = (data && (data.detections || data.predictions || data.boxes)) || null;
    if (!rows || !rows.length) return null;
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var name = String(r.cls || r.class || r.label || r.name || "").toLowerCase().replace(/\s+/g, "");
      var cls = REMOTE_MAP[name] || "car";
      var b = r.bbox || r.box || null;
      if (!b || b.length < 4) continue;
      var x = +b[0], y = +b[1], w = +b[2], h = +b[3];
      if (b[2] > 1.02 || b[3] > 1.02) {      /* pixel xyxy sent instead */
        var W = img0.naturalWidth || 1, H = img0.naturalHeight || 1;
        x /= W; y /= H; w = w / W; h = h / H;
      }
      if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) continue;
      out.push({
        cls: cls.toUpperCase(), kind: KIND[cls], bucket: cls,
        conf: clamp(+r.conf || +r.confidence || 0.7, 0.01, 0.99),
        bbox: [clamp(x, 0, 1), clamp(y, 0, 1), clamp(Math.min(w, 1 - x), 0, 1), clamp(Math.min(h, 1 - y), 0, 1)]
      });
    }
    return out.length ? out : null;
  }
  var img0 = null;

  /* --------------------------------------------------------------- heuristic */
  function analyse(img) {
    var MAXW = 320, MAXH = 400;
    var nw = img.naturalWidth || img.width || 1;
    var nh = img.naturalHeight || img.height || 1;
    var W = Math.min(MAXW, nw);
    var H = Math.round(W * nh / nw);
    if (H > MAXH) { H = MAXH; W = Math.round(H * nw / nh); }
    W = Math.max(24, W); H = Math.max(24, H);

    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var g = cv.getContext("2d");
    g.drawImage(img, 0, 0, W, H);
    var d;
    try {
      d = g.getImageData(0, 0, W, H).data;
    } catch (e) {
      /* file:// pages taint local images on Chrome/Firefox: say so instead of
         pretending the frame had no vehicles */
      var t = new Error("canvas-tainted");
      t.code = "TAINT";
      throw t;
    }

    var n = W * H, i, x, y;
    var lum = new Float32Array(n), sat = new Float32Array(n);
    var warm = new Float32Array(n);   /* red/orange beacon energy */
    for (i = 0; i < n; i++) {
      var r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2];
      lum[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
      var mx = r > gg ? (r > b ? r : b) : (gg > b ? gg : b);
      var mn = r < gg ? (r < b ? r : b) : (gg < b ? gg : b);
      sat[i] = mx ? (mx - mn) / mx : 0;
      /* saturated red or blue strobe paint is the emergency tell */
      var redish = r > 105 && r - Math.max(gg, b) > 42;
      var bluish = b > 105 && b - Math.max(r, gg) > 42;
      warm[i] = (redish ? 1 : 0) + (bluish ? 0.55 : 0);
    }

    /* edge energy: forward differences, then a cheap two-pass box blur */
    var grad = new Float32Array(n);
    for (y = 1; y < H - 1; y++) {
      var row = y * W;
      for (x = 1; x < W - 1; x++) {
        i = row + x;
        var gx = lum[i + 1] - lum[i - 1];
        var gy = lum[i + W] - lum[i - W];
        grad[i] = Math.sqrt(gx * gx + gy * gy);
      }
    }
    var blur = new Float32Array(n), R = 3;
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        var s = 0, c = 0;
        for (var yy = y - R; yy <= y + R; yy++) {
          if (yy < 0 || yy >= H) continue;
          for (var xx = x - R; xx <= x + R; xx++) {
            if (xx < 0 || xx >= W) continue;
            s += grad[yy * W + xx]; c++;
          }
        }
        blur[y * W + x] = s / (c || 1);
      }
    }

    /* threshold from the road band only: sky and empty asphalt stay out */
    var y0 = Math.floor(H * 0.13), y1 = Math.floor(H * 0.97);
    var sum = 0, sum2 = 0, cnt = 0;
    for (y = y0; y < y1; y++) {
      for (x = 0; x < W; x++) {
        var v = blur[y * W + x];
        sum += v; sum2 += v * v; cnt++;
      }
    }
    var mean = sum / (cnt || 1);
    var sd = Math.sqrt(Math.max(0, sum2 / (cnt || 1) - mean * mean));
    var thr = mean + sd * 1.15;

    var mask = new Uint8Array(n);
    for (y = y0; y < y1; y++) {
      for (x = 0; x < W; x++) {
        i = y * W + x;
        /* strong edge, or a clearly painted body panel - paint gives the
           flood fill something solid to grow inside on flat photos */
        if (blur[i] > thr) { mask[i] = 1; continue; }
        if (sat[i] > 0.55 && lum[i] > 28 && lum[i] < 246) mask[i] = 1;
      }
    }

    /* erode twice: thin bridges merge neighbouring cars and tree branches,
       so cut them first and grow the boxes back afterwards */
    function erode(src) {
      var dst = new Uint8Array(n);
      for (var yy = 1; yy < H - 1; yy++) {
        var r0 = yy * W;
        for (var xx = 1; xx < W - 1; xx++) {
          var pp = r0 + xx;
          if (src[pp] && src[pp - 1] && src[pp + 1] && src[pp - W] && src[pp + W]) dst[pp] = 1;
        }
      }
      return dst;
    }
    var eroded = erode(erode(mask));
    var kept = 0;
    for (i = 0; i < n; i++) if (eroded[i]) kept++;
    var GROW = kept > n * 0.0015 ? 2 : 0;      /* too flat to erode: keep raw */
    var work = GROW ? eroded : mask;

    /* connected components (4-neighbour flood fill) */
    var seen = new Uint8Array(n);
    var stack = new Int32Array(n);
    var boxes = [];
    for (i = 0; i < n; i++) {
      if (!work[i] || seen[i]) continue;
      var sp = 0;
      stack[sp++] = i;
      seen[i] = 1;
      var minx = W, maxx = 0, miny = H, maxy = 0, area = 0, e = 0, wsum = 0, ssum = 0;
      while (sp) {
        var p = stack[--sp];
        var px = p % W, py = (p - px) / W;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        if (py < miny) miny = py; if (py > maxy) maxy = py;
        area++; e += blur[p]; wsum += warm[p]; ssum += sat[p];
        if (px > 0 && work[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (px < W - 1 && work[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (py > 0 && work[p - W] && !seen[p - W]) { seen[p - W] = 1; stack[sp++] = p - W; }
        if (py < H - 1 && work[p + W] && !seen[p + W]) { seen[p + W] = 1; stack[sp++] = p + W; }
      }
      minx = Math.max(0, minx - GROW); miny = Math.max(0, miny - GROW);
      maxx = Math.min(W - 1, maxx + GROW); maxy = Math.min(H - 1, maxy + GROW);
      var bw = maxx - minx + 1, bh = maxy - miny + 1;
      var frac = (bw * bh) / n;
      var filled = area / (bw * bh);
      if (area < n * 0.0015) continue;
      if (frac < 0.004 || frac > 0.42) continue;
      if (filled < 0.22) continue;                    /* wispy, not a body */
      if (bh < H * 0.04 || bw < W * 0.02) continue;
      var ar = bw / bh;
      var meanSat = ssum / (area || 1);
      /* lane paint and kerbs are wide, flat and almost grey - not vehicles */
      if (ar < 0.16 || ar > 4.5) continue;
      if (meanSat < 0.12 && ar > 2.2) continue;
      if (minx <= 1 && maxx >= W - 2) continue;
      boxes.push({
        x: minx / W, y: miny / H, w: bw / W, h: bh / H,
        energy: e / (area || 1), warmShare: wsum / (area || 1), frac: frac
      });
    }

    /* merge near-duplicates, drop boxes nested inside a bigger one */
    boxes.sort(function (a, b) { return b.frac - a.frac; });
    var keep = [];
    function iou(a, b) {
      var ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      var iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      var inter = ix * iy;
      if (inter <= 0) return 0;
      return inter / (a.w * a.h + b.w * b.h - inter);
    }
    function inside(a, b) {
      var ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      var iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      return (ix * iy) / (a.w * a.h || 1);
    }
    for (var k = 0; k < boxes.length; k++) {
      var b = boxes[k], dup = false;
      for (var j = 0; j < keep.length; j++) {
        if (iou(b, keep[j]) > 0.30 || inside(b, keep[j]) > 0.80) { dup = true; break; }
      }
      if (!dup) keep.push(b);
    }

    /* classify + score */
    var out = [];
    for (k = 0; k < keep.length && out.length < 9; k++) {
      var q = keep[k];
      var ar2 = q.w / q.h;
      var areaR = q.w * q.h;
      var cls;
      if (q.warmShare > 0.055) cls = "emergency";          /* strobe red/blue */
      else if (q.h > 0.185 && ar2 < 1.35) cls = "truck";   /* tall, boxy body */
      else if (ar2 < 0.66 && q.h < 0.16 && areaR < 0.05) cls = "motorcycle";
      else if (ar2 > 1.9) cls = "truck";
      else cls = "car";
      var rel = clamp((q.energy - thr) / (sd * 2.6 + 1e-6), 0, 1);
      var conf = 0.58 + 0.32 * rel + (cls === "emergency" ? 0.02 : 0);
      conf = Math.round(clamp(conf, 0.58, 0.92) * 100) / 100;
      var bx = clamp(q.x, 0, 0.999), by = clamp(q.y, 0, 0.999);
      var bw2 = Math.min(q.w, 1 - bx), bh2 = Math.min(q.h, 1 - by);
      out.push({
        cls: cls.toUpperCase(), kind: KIND[cls], bucket: cls, conf: conf,
        bbox: [Math.round(bx * 10000) / 10000, Math.round(by * 10000) / 10000,
               Math.round(bw2 * 10000) / 10000, Math.round(bh2 * 10000) / 10000]
      });
    }
    out.sort(function (a, b) { return b.conf - a.conf; });
    return out;
  }

  function counts(dets) {
    var c = { total: dets.length, car: 0, motorcycle: 0, truck: 0, emergency: 0 };
    var raw = { car: 0, motorcycle: 0, truck: 0, ambulance: 0, firetruck: 0 };
    for (var i = 0; i < dets.length; i++) {
      var d = dets[i];
      if (c[d.bucket] === undefined) continue;
      c[d.bucket]++;
      var key = String(d.cls || "").toLowerCase();
      if (key === "firetruck" || key === "fire") raw.firetruck++;
      else if (key === "ambulance" || key === "police") raw.ambulance++;
      else if (raw[key] !== undefined) raw[key]++;
    }
    c.raw = raw;
    return c;
  }

  /* every call decodes the bytes again: no bitmap, canvas or result is kept,
     so a re-scan can never hand back boxes from the previous run */
  var runs = 0;

  function freshSource(img, blob, cb) {
    if (blob && window.createImageBitmap) {
      window.createImageBitmap(blob).then(
        function (bmp) { cb(null, bmp, blob); },
        function () { cb(null, img, blob); });
      return;
    }
    var p = window.location.protocol;
    if ((p === "http:" || p === "https:") && window.fetch && window.createImageBitmap) {
      window.fetch(img.currentSrc || img.src, { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); })
        .then(function (b) {
          return window.createImageBitmap(b).then(function (bmp) { return { bmp: bmp, bytes: b }; });
        })
        .then(function (pair) { cb(null, pair.bmp, pair.bytes); })
        .catch(function () { cb(null, img, null); });
      return;
    }
    cb(null, img, blob || null);        /* file:// - only the element is available */
  }

  function preview(img, blob, cb, run) {
    var ep = endpointReady();

    freshSource(img, blob, function (err, drawable, bytes) {
      if (err) { cb(err); return; }
      var meta = { run: run, decoded: drawable !== img };

      function local() {
        window.setTimeout(function () {
          var dets;
          try { dets = analyse(drawable); } catch (e) {
            if (drawable !== img && drawable.close) drawable.close();
            cb(e);
            return;
          }
          if (drawable !== img && drawable.close) drawable.close();
          cb(null, dets, "client_preview", meta);
        }, 0);
      }

      if (!ep || !bytes || !window.FormData) { local(); return; }
      var fd = new FormData();
      fd.append("image", bytes, bytes.name || "frame.jpg");
      window.fetch(ep, {
        method: "POST", body: fd, cache: "no-store",
        headers: { Accept: "application/json" }
      })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (data) {
          var dets = normalizeRemote(data);
          if (!dets) throw new Error("no detections");
          if (drawable !== img && drawable.close) drawable.close();
          cb(null, dets, "live", meta);
        })
        .catch(local);
    });
  }

  function detect(img, blob, cb) {
    img0 = img;
    runs += 1;
    var run = runs;
    if (!configured()) { preview(img, blob, cb, run); return; }

    decodeFresh(img, blob).then(function (src) {
      return runModel(src);
    }).then(function (r) {
      cb(null, r.dets, "live", { run: run, ms: r.ms, model: LABEL, engine: "onnxruntime-web" });
    }, function (err) {
      if (window.console && console.warn) {
        console.warn("CAMERA_ML pass failed, preview detector in use:", err);
      }
      preview(img, blob, cb, run);
    });
  }

  function warm() {
    if (!configured() || sessionP) return;
    loadSession().catch(function () {});
  }

  M.clientDetector = {
    detect: detect,
    warm: warm,
    state: function () { return loadState; },
    modelLabel: function () { return LABEL; },
    modelPath: MODEL_PATH,
    confidence: { default: CONF, truck: TRUCK_CONF },
    runs: function () { return runs; },
    counts: counts,
    analyse: analyse,
    idleNote: IDLE,
    classes: CLS.slice()
  };
})(window.M3);
