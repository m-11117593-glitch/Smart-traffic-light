window.M3 = window.M3 || {};
(function (M) {
  "use strict";

  /* Lightweight isometric city backdrop. No WebGL, no library, theme-aware. */
  function heroCity(canvas) {
    var ctx = canvas.getContext("2d");
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0, h = 0, cx = 0, cy = 0;
    var mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    var pulses = [];
    /* motion is always on: the animation must show in every browser, not just here */
  var reduce = false;
    var raf = null;
    var t0 = performance.now();
    var FALLBACK = {
      surface: "#FFFFFF", "hero-grid": "#CBD5E1", "hero-pulse": "#2563EB", "hero-pulse-2": "#6366F1"
    };

    function pal() {
      var p = (M.theme && M.theme.palette()) || {};
      return {
        surface: p.surface || FALLBACK.surface,
        grid: p["hero-grid"] || FALLBACK["hero-grid"],
        pulse: p["hero-pulse"] || FALLBACK["hero-pulse"],
        pulse2: p["hero-pulse-2"] || FALLBACK["hero-pulse-2"]
      };
    }

    function fit() {
      w = canvas.clientWidth || 600;
      h = canvas.clientHeight || 340;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = w * 0.64;
      cy = h * 0.34;
    }

    function iso(x, y) {
      return [cx + (x - y) * 30, cy + (x + y) * 14];
    }

    function seedPulses() {
      pulses = [];
      for (var i = 0; i < 11; i++) {
        pulses.push({
          lane: Math.floor(Math.random() * 9) - 4,
          dir: Math.random() < 0.5 ? 1 : -1,
          p: Math.random(),
          speed: 0.05 + Math.random() * 0.06,
          hot: Math.random() < 0.3
        });
      }
    }

    function frame(ts) {
      var t = (ts - t0) / 1000;
      var c = pal();
      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(mouse.x * 12, mouse.y * 8);

      for (var i = -5; i <= 5; i++) {
        var a = iso(i, -5), b = iso(i, 5);
        var cc = iso(-5, i), dd = iso(5, i);
        var fade = 1 - Math.min(1, Math.abs(i) / 6);
        var avenue = i % 2 === 0;
        ctx.lineWidth = avenue ? 1.6 : 1;
        ctx.strokeStyle = c.grid;
        ctx.globalAlpha = (avenue ? 0.62 : 0.34) * fade + 0.08;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cc[0], cc[1]); ctx.lineTo(dd[0], dd[1]); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      /* intersection studs, drawn once per frame at fixed coordinates */
      for (var gx = -3; gx <= 3; gx += 2) {
        for (var gy = -3; gy <= 3; gy += 2) {
          var q = iso(gx, gy);
          ctx.fillStyle = c.pulse;
          ctx.globalAlpha = 0.18;
          ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.55;
          ctx.beginPath(); ctx.arc(q[0], q[1], 1.8, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      pulses.forEach(function (p) {
        p.p += p.speed * (reduce ? 0 : 1);
        if (p.p > 1) { p.p = 0; p.lane = Math.floor(Math.random() * 9) - 4; }
        var along = -5 + p.p * 10;
        var pt = p.dir > 0 ? iso(p.lane, along) : iso(along, p.lane);
        var col = p.hot ? c.pulse : c.pulse2;
        /* soft drop shadow instead of additive neon bloom */
        ctx.save();
        ctx.shadowColor = col;
        ctx.shadowBlur = p.hot ? 10 : 6;
        ctx.shadowOffsetY = 1;
        ctx.fillStyle = col;
        ctx.globalAlpha = p.hot ? 0.95 : 0.5;
        ctx.beginPath();
        ctx.roundRect(pt[0] - 2.4, pt[1] - 2.4, 4.8, 4.8, 1.6);
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();

      /* fade the grid out towards the left so the headline stays readable */
      /* cursor sensor field: a soft radar glow with two slow sweep rings */
    if (mouse.seen) {
      var sx = (mouse.x * 0.5 + 0.5) * w;
      var sy = (mouse.y * 0.5 + 0.5) * h;
      var rad = Math.max(150, w * 0.24);
      var gp = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
      gp.addColorStop(0, hexFade(c.pulse, 0.16));
      gp.addColorStop(0.6, hexFade(c.pulse, 0.05));
      gp.addColorStop(1, hexFade(c.pulse, 0));
      ctx.fillStyle = gp;
      ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
      var ph = (performance.now() % 2800) / 2800;
      for (var k = 0; k < 2; k++) {
        var pk = (ph + k * 0.5) % 1;
        ctx.beginPath();
        ctx.arc(sx, sy, 16 + pk * Math.min(w, 420) * 0.55, 0, Math.PI * 2);
        ctx.strokeStyle = hexFade(c.pulse, 0.24 * (1 - pk));
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    var mask = ctx.createLinearGradient(0, 0, w, 0);
      mask.addColorStop(0, c.surface);
      mask.addColorStop(0.46, hexFade(c.surface, 0.78));
      mask.addColorStop(0.74, hexFade(c.surface, 0.28));
      mask.addColorStop(1, hexFade(c.surface, 0));
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, w, h);

      if (!reduce) raf = requestAnimationFrame(frame);
    }

    /* Accept #RRGGBB (or rgb()) and return it with an alpha channel. */
    function hexFade(col, alpha) {
      var m = /^#([0-9a-f]{6})$/i.exec(col);
      if (!m) return col;
      var n = parseInt(m[1], 16);
      return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
    }

    function onMove(e) {
      var r = canvas.getBoundingClientRect();
      mouse.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      mouse.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      mouse.seen = true;
    }

    fit();
    seedPulses();
    if (reduce) { frame(performance.now()); } else { raf = requestAnimationFrame(frame); }
    canvas.addEventListener("pointermove", onMove);
    window.addEventListener("resize", fit);

    var off = M.theme && M.theme.onChange ? M.theme.onChange(function () { if (reduce) frame(performance.now()); }) : null;

    return function stop() {
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", fit);
    };
  }

  M.heroCity = heroCity;
})(window.M3);
