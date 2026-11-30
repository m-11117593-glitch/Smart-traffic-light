window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  /* motion is always on: the animation must show in every browser, not just here */
  var reduce = false;
  var hasGsap = typeof window.gsap !== "undefined";

  /* Count from 0 to a value. Uses GSAP when present, requestAnimationFrame otherwise. */
  M.countUp = function (el, to, dec, suffix) {
    if (!el) return;
    var d = (dec === undefined) ? 1 : dec;
    var tail = suffix || "";
    if (to === null || to === undefined || isNaN(to)) {
      el.innerHTML = "<span class=\"missing\">&#8212;</span>";
      return;
    }
    if (reduce) { el.textContent = M.F.num(to, d) + tail; return; }
    if (hasGsap) {
      var o = { v: 0 };
      window.gsap.to(o, {
        v: to, duration: 1.15, ease: "power3.out",
        onUpdate: function () { el.textContent = M.F.num(o.v, d) + tail; }
      });
      return;
    }
    var start = null, dur = 1100;
    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = M.F.num(to * e, d) + tail;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  };

  /* Staggered reveal for card lists. No-op under reduced motion. */
  M.reveal = function (els, opts) {
    if (!els || !els.length) return;
    if (reduce || !hasGsap) return;
    var o = opts || {};
    window.gsap.fromTo(els,
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, duration: (o.duration || .5), stagger: (o.stagger || .07), ease: "power3.out",
        delay: (o.delay || 0), overwrite: true, clearProps: "transform" });
  };
})(window.M3);
