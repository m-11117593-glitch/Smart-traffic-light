window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var KEY = "m3-theme";
  var VARS = [
    "surface", "bg", "ink", "body", "muted", "line",
    "hero-grid", "hero-pulse", "hero-pulse-2",
    "map-ground", "map-ground-2", "road", "road-edge", "lane",
    "veh", "veh-bus", "evp", "queue", "blocked", "map-chip", "map-ink"
  ];
  var listeners = [];
  var ver = 0;
  var cache = null;

  function read() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function write(v) {
    try { window.localStorage.setItem(KEY, v); } catch (e) { /* file:// or private mode */ }
  }
  function get() {
    var t = document.documentElement.getAttribute("data-theme");
    return t === "dark" ? "dark" : "light";
  }
  function apply(t) {
    var next = t === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    ver++; cache = null;
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](next); } catch (e) { /* one bad listener must not stop the rest */ }
    }
    return next;
  }
  function set(t) { var n = apply(t); write(n); return n; }
  function toggle() { return set(get() === "dark" ? "light" : "dark"); }

  function palette() {
    if (cache && cache.v === ver) return cache.p;
    var cs = window.getComputedStyle(document.documentElement);
    var p = {};
    for (var i = 0; i < VARS.length; i++) {
      var v = cs.getPropertyValue("--" + VARS[i]).trim();
      if (v) p[VARS[i]] = v;
    }
    cache = { v: ver, p: p };
    return p;
  }

  function init() {
    /* The head script already picked the theme; only repair a missing value. */
    if (!document.documentElement.getAttribute("data-theme")) {
      apply(read() === "dark" ? "dark" : "light");
    }
    /* Light is the intended first impression even on OS-dark machines,
       so the OS setting is deliberately not followed; only the toggle decides. */
  }

  M.theme = {
    init: init, get: get, set: set, toggle: toggle, apply: apply, palette: palette,
    version: function () { return ver; },
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
  };
})(window.M3);
