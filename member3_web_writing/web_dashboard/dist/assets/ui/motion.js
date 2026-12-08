window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  /* a tilt you notice only at the edge of your eye: 1.6deg at most */
  var TILT_MAX = 1.6;
  var MAG_MAX = 2;
  var POP = 1.004;
  var EASE = 0.17;
  var coarse = !!(window.matchMedia && window.matchMedia("(hover: none)").matches);
  var items = [];
  var raf = null;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function loop() {
    var moving = false;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.el.isConnected) { items.splice(i--, 1); continue; }
      var dx = it.trx - it.rx, dy = it.try_ - it.ry;
      var mx = it.ttx - it.tx, my = it.tty - it.ty;
      var dp = it.tpop - it.pop;
      if (Math.abs(dx) < 0.02 && Math.abs(dy) < 0.02 && Math.abs(mx) < 0.02 &&
          Math.abs(my) < 0.02 && Math.abs(dp) < 0.0002) {
        continue;
      }
      it.rx += dx * EASE; it.ry += dy * EASE;
      it.tx += mx * EASE; it.ty += my * EASE; it.pop += dp * EASE;
      if (it.tilt) {
        it.el.style.setProperty("--rx", it.rx.toFixed(2) + "deg");
        it.el.style.setProperty("--ry", it.ry.toFixed(2) + "deg");
        it.el.style.setProperty("--pop", it.pop.toFixed(4));
      }
      if (it.magnet) {
        it.el.style.setProperty("--tx", it.tx.toFixed(2) + "px");
        it.el.style.setProperty("--ty", it.ty.toFixed(2) + "px");
      }
      moving = true;
    }
    raf = moving ? window.requestAnimationFrame(loop) : null;
  }

  function kick() { if (!raf) raf = window.requestAnimationFrame(loop); }

  function bind(el, opts) {
    if (el.__motion) return;
    var it = { el: el, tilt: !!opts.tilt, magnet: !!opts.magnet,
      rx: 0, ry: 0, trx: 0, try_: 0, tx: 0, ty: 0, ttx: 0, tty: 0, pop: 1, tpop: 1 };
    el.__motion = it;
    items.push(it);

    el.addEventListener("pointermove", function (e) {
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var px = clamp((e.clientX - r.left) / r.width, 0, 1);
      var py = clamp((e.clientY - r.top) / r.height, 0, 1);
      el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      if (it.tilt) { it.trx = (0.5 - py) * 2 * TILT_MAX; it.try_ = (px - 0.5) * 2 * TILT_MAX; it.tpop = POP; }
      if (it.magnet) { it.ttx = (px - 0.5) * 2 * MAG_MAX; it.tty = (py - 0.5) * 2 * MAG_MAX; }
      kick();
    });

    el.addEventListener("pointerleave", function () {
      it.trx = 0; it.try_ = 0; it.ttx = 0; it.tty = 0; it.tpop = 1;
      el.style.removeProperty("--mx"); el.style.removeProperty("--my");
      kick();
    });
  }

  /* Only small, self-contained tiles tilt. Wide strips, panels and anything
     text-heavy stay perfectly flat so nothing shifts between lines. */
  var TILT_SEL = ".stat, .kpi, .thumb";
  /* Cards that only get the sheen and the border: canvases and charts keep
     a flat surface so hover coordinates stay exact. */
  /* the camera stage is flat on purpose: bounding boxes are hover targets */
  var SHEEN_SEL = ".chart, .pane, .sensor-stage";

  function upgrade(root) {
    var scope = root && root.querySelectorAll ? root : document;
    if (!coarse) {
      Array.prototype.forEach.call(scope.querySelectorAll(TILT_SEL), function (el) {
        el.classList.add("widget", "widget-tilt");
        bind(el, { tilt: true });
      });
      Array.prototype.forEach.call(scope.querySelectorAll(SHEEN_SEL), function (el) {
        el.classList.add("widget");
        bind(el, {});
      });
      Array.prototype.forEach.call(scope.querySelectorAll(".btn, #theme-toggle, [data-role=play]"), function (el) {
        el.classList.add("magnetic");
        bind(el, { magnet: true });
      });
    }
    /* segmented controls: a sliding pill instead of an instant colour swap */
    Array.prototype.forEach.call(scope.querySelectorAll(".seg"), function (seg) {
      var kids = seg.querySelectorAll("button");
      var pill = seg.querySelector(".seg-pill");
      if (!pill) {
        pill = document.createElement("span");
        pill.className = "seg-pill";
        pill.setAttribute("aria-hidden", "true");
        seg.insertBefore(pill, seg.firstChild);
      }
      function sync() {
        var on = seg.querySelector("button.on") || kids[0];
        if (!on) return;
        /* measure the real button so the pill hugs the selected label exactly.
           clientLeft drops the seg's own border, so the pill lands on the
           button's border box, not one pixel past it. */
        var sr = seg.getBoundingClientRect();
        var br = on.getBoundingClientRect();
        var x = br.left - sr.left - (seg.clientLeft || 0);
        var w = br.width;
        if (window.gsap) {
          window.gsap.to(pill, { left: x, width: w, duration: 0.34, ease: "power3.out", overwrite: "auto" });
        } else {
          pill.style.left = x + "px";
          pill.style.width = w + "px";
        }
      }
      seg.__sync = sync;
      Array.prototype.forEach.call(kids, function (b) { b.addEventListener("click", function () { window.setTimeout(sync, 0); }); });
      if (!seg.__resizeBound) {
        seg.__resizeBound = true;
        window.addEventListener("resize", function () { window.requestAnimationFrame(sync); });
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { sync(); }).catch(function () {});
      }
      sync();
    });
  }

  function enter(root) {
    if (!window.gsap || coarse || document.hidden) return;
    var els = (root || document).querySelectorAll(".widget");
    if (!els.length) return;
    window.gsap.fromTo(els,
      { y: 18, scale: 0.985, opacity: 0 },
      { y: 0, scale: 1, opacity: 1, duration: 0.55, stagger: 0.06, ease: "power3.out",
        overwrite: true, clearProps: "transform,opacity" });
    /* watchdog: a stalled ticker must never leave a card half faded */
    window.setTimeout(function () {
      if (window.gsap) window.gsap.killTweensOf(els);
      Array.prototype.forEach.call(els, function (el) {
        el.style.removeProperty("opacity");
        el.style.removeProperty("transform");
      });
    }, 1300);
  }

  M.motion = {
    enabled: !coarse,
    upgrade: upgrade,
    enter: enter,
    /* older call sites */
    bindWidgets: function (root) { upgrade(root); }
  };
})(window.M3);