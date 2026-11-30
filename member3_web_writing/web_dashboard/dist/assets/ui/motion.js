window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var MAX_DEG = 3.5;
  var EASE = 0.16;
  var coarse = !!(window.matchMedia && window.matchMedia("(hover: none)").matches);

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* Spotlight + damped tilt for one card. Values are written to CSS custom
     properties so the stylesheet owns the actual transform and easing. */
  function bindOne(el) {
    if (el.__motion) return;
    el.__motion = true;
    var cur = { rx: 0, ry: 0 }, target = { rx: 0, ry: 0 }, raf = 0;

    function frame() {
      cur.rx += (target.rx - cur.rx) * EASE;
      cur.ry += (target.ry - cur.ry) * EASE;
      if (Math.abs(target.rx - cur.rx) < 0.02) cur.rx = target.rx;
      if (Math.abs(target.ry - cur.ry) < 0.02) cur.ry = target.ry;
      el.style.setProperty("--rx", cur.rx.toFixed(2) + "deg");
      el.style.setProperty("--ry", cur.ry.toFixed(2) + "deg");
      var moving = cur.rx !== target.rx || cur.ry !== target.ry;
      raf = moving ? window.requestAnimationFrame(frame) : 0;
    }

    function kick() { if (!raf) raf = window.requestAnimationFrame(frame); }

    el.addEventListener("pointermove", function (e) {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var px = clamp((e.clientX - r.left) / r.width, 0, 1);
      var py = clamp((e.clientY - r.top) / r.height, 0, 1);
      el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      target.ry = (px - 0.5) * 2 * MAX_DEG;
      target.rx = (0.5 - py) * 2 * MAX_DEG;
      kick();
    });

    el.addEventListener("pointerleave", function () {
      target.rx = 0;
      target.ry = 0;
      el.style.removeProperty("--mx");
      el.style.removeProperty("--my");
      kick();
    });
  }

  M.motion = {
    enabled: !coarse,
    /* Safe to call repeatedly: cards already bound are skipped. */
    bindWidgets: function (root) {
      if (coarse) return;
      var scope = root && root.querySelectorAll ? root : document;
      var list = scope.querySelectorAll(".pipeline-step, .kpi");
      Array.prototype.forEach.call(list, bindOne);
    }
  };
})(window.M3);
