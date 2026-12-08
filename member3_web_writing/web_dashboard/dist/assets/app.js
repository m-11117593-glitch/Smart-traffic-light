window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var ROUTES = {
    landing: { title: "Overview", view: "landing" },
    algorithm: { title: "Algorithm", view: "algorithm" },
    sensor: { title: "Sensor", view: "sensor" }
  };
  var current = null;

  function viewEl() { return document.getElementById("view"); }

  function paintNav(route) {
    var items = document.querySelectorAll(".nav-item");
    Array.prototype.forEach.call(items, function (a) {
      a.classList.toggle("active", a.getAttribute("data-route") === route);
    });
  }

  function go(route) {
    if (!ROUTES[route]) route = "landing";
    if (current && current !== route) {
      var prev = M.views[ROUTES[current].view];
      if (prev && prev.unmount) prev.unmount();
    }
    current = route;
    document.getElementById("crumb").textContent = ROUTES[route].title;
    paintNav(route);
    var v = M.views[ROUTES[route].view];
    var el = viewEl();
    el.classList.remove("view-enter");
    void el.offsetWidth;
    el.classList.add("view-enter");
    if (v && v.mount) v.mount(el);
      /* DOM is fresh: wire spotlight and tilt after the view has built it */
      if (M.motion) { M.motion.upgrade(el); M.motion.enter(el); }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function routeFromHash() {
    var h = (location.hash || "").replace(/^#/, "");
    return ROUTES[h] ? h : "landing";
  }

  function buildScenarioPicker() {
    var sel = document.getElementById("scenario");
    var list = M.F.scenarios();
    if (!sel) return;
    if (!list.length) { sel.innerHTML = "<option>mean</option>"; return; }
    sel.innerHTML = list.map(function (s) {
      return "<option value=\"" + s.id + "\">" + s.label + "</option>";
    }).join("");
    sel.value = M.F.state.scenario;
    sel.addEventListener("change", function () {
      M.F.setScenario(sel.value);
      var v = M.views[ROUTES[current].view];
      if (v && v.refresh) v.refresh(viewEl());
        if (M.motion) M.motion.bindWidgets(viewEl());
      else go(current);
    });
  }

  function initTheme() {
    if (!M.theme) return;
    M.theme.init();
    var btn = document.getElementById("theme-toggle");
    function sync() {
      var dark = M.theme.get() === "dark";
      if (!btn) return;
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
      btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    }
    if (btn) btn.addEventListener("click", function () { M.theme.toggle(); });
    M.theme.onChange(function () {
      sync();
      /* canvas colours are read per frame, so repaint whatever is on screen */
      var v = M.views[ROUTES[current] ? ROUTES[current].view : "landing"];
      if (v && v.player && v.player.draw) v.player.draw();
    });
    sync();
  }

  function init() {
    initTheme();
    buildScenarioPicker();
    var demo = document.getElementById("demo-badge");
    if (demo) demo.hidden = !M.F.hasDemo();
    var d = M.F.data || {};
    var clock = document.getElementById("build-clock");
    if (clock && d.generated_utc) clock.textContent = "build " + d.generated_utc.slice(0, 10);
    var foot = document.getElementById("foot-src");
    if (foot) {
      var n = (d.metrics || []).length;
      foot.textContent = n + " metrics - " + (M.F.hasLive() ? "M2 SUMO runs, 5 seeds and mean" : "all demo") + " - numbers.js";
    }
    if (!location.hash) location.hash = "#landing";
    window.addEventListener("hashchange", function () { go(routeFromHash()); });
    go(routeFromHash());
  }

  M.app = { go: go, init: init };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window.M3);
