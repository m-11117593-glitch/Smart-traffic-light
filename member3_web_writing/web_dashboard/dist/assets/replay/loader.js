window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  /* Chunk scripts are plain <script> tags (no fetch, no modules) so that
     file:// works. Each chunk calls M3.chunkReady(arm, idx) after assigning
     its frames into M3.ReplayChunks[arm][idx]. */
  M.ReplayChunks = M.ReplayChunks || {};
  var waiters = {};

  M.chunkReady = function (arm, idx) {
    var k = arm + ":" + idx;
    var list = waiters[k] || [];
    waiters[k] = [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](); } catch (e) { /* keep the rest alive */ }
    }
  };

  function pad(n) { return n < 10 ? "0" + n : "" + n; }

  /* One replay file per (scenario, arm): the key is "scenario|arm" and the
     chunk script is named after meta.slug. */
  function Loader(arm, scen) {
    this.arm = arm;
    this.scen = scen || null;
    this.key = scen ? scen + "|" + arm : arm;
    var meta = (M.REPLAY_FILES && M.REPLAY_FILES.arms) ? M.REPLAY_FILES.arms[this.key] : null;
    this.meta = meta || null;
    this.slug = (meta && meta.slug) || arm;
    this.chunkFrames = meta ? meta.chunk_frames : 300;
    this.frames = meta ? meta.frames : 0;
    this.nchunks = meta ? meta.chunks : 0;
    this.inflight = {};
    this.listeners = [];
  }
  Loader.prototype.on = function (fn) { this.listeners.push(fn); return this; };
  Loader.prototype.emit = function (type, data) {
    for (var i = 0; i < this.listeners.length; i++) {
      try { this.listeners[i](type, data); } catch (e) { /* ignore */ }
    }
  };
  Loader.prototype.available = function () { return !!this.meta; };
  Loader.prototype.has = function (idx) {
    var c = M.ReplayChunks[this.key];
    return !!(c && c[idx]);
  };
  Loader.prototype.chunkOf = function (t) {
    var i = Math.floor(t / this.chunkFrames);
    if (i < 0) i = 0;
    if (this.nchunks && i >= this.nchunks) i = this.nchunks - 1;
    return i;
  };
  Loader.prototype.isReady = function (t) { return this.has(this.chunkOf(t)); };

  /* Loads a chunk once. Callback fires when frames are actually present. */
  Loader.prototype.ensure = function (idx, cb) {
    var self = this;
    if (!this.meta || idx < 0 || idx >= this.nchunks) { if (cb) cb(false); return; }
    if (this.has(idx)) { if (cb) cb(true); return; }
    var key = this.key + ":" + idx;
    if (cb) { (waiters[key] = waiters[key] || []).push(function () { cb(true); }); }
    if (this.inflight[idx]) return;
    this.inflight[idx] = true;
    var s = document.createElement("script");
    s.src = "assets/data/replay_" + this.slug + "_c" + pad(idx) + ".js?v=103";
    s.async = true;
    s.onload = function () {
      self.inflight[idx] = false;
      self.emit("chunk", idx);
      M.chunkReady(self.key, idx);
    };
    s.onerror = function () {
      self.inflight[idx] = false;
      self.emit("error", idx);
    };
    document.head.appendChild(s);
  };

  /* Returns the frame at integer second t, or null when its chunk is not loaded. */
  Loader.prototype.frameAt = function (t) {
    var c = M.ReplayChunks[this.key];
    if (!c) return null;
    var idx = this.chunkOf(t);
    var arr = c[idx];
    if (!arr) return null;
    var off = Math.floor(t) - idx * this.chunkFrames;
    if (off < 0 || off >= arr.length) return null;
    return arr[off];
  };

  M.Replay = M.Replay || {};
  M.Replay.Loader = Loader;
})(window.M3);
