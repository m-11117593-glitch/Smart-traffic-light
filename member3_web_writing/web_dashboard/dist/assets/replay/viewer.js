window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }
  function mmss(t) {
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return pad2(m) + ":" + pad2(s);
  }
  function armLabel(id) {
    var arms = M.F.arms();
    for (var i = 0; i < arms.length; i++) if (arms[i].id === id) return arms[i].label;
    return id;
  }
  var TINT = {
    A0_fixed: "var(--bar-a0)", A1_actuated: "var(--bar-a1)", A2_maxpressure: "var(--bar-a2)",
    A3_ppo: "var(--bar-a3)", A4_fixed_evp: "var(--bar-a4)", A5_maxpressure_evp: "var(--bar-a5)",
    A6_ppo_evp: "var(--bar-a6)", GreenWave_v1_1: "var(--bar-gw1)", "GreenWave_v1.1": "var(--bar-gw1)",
    GreenWave_v2: "var(--bar-gw2)"
  };
  var TYPE = { 0: "Car", 1: "Bus", 2: "Ambulance" };

  /* which seeds actually shipped frames, so an empty pane says where to look */
  function seedsWithReplays() {
    var arms = (M.REPLAY_FILES && M.REPLAY_FILES.arms) || {};
    var seen = {}, list = [];
    for (var k in arms) {
      if (!Object.prototype.hasOwnProperty.call(arms, k)) continue;
      var s = arms[k].scenario;
      if (s && !seen[s]) { seen[s] = 1; list.push(s); }
    }
    if (!list.length) return "";
    list.sort();
    return " (seeds " + list.map(function (x) { return x.replace(/^s/, ""); }).join(", ") + ")";
  }

  function SplitReplay(host, opts) {
    this.host = host;
    this.opts = opts || {};
    this.arms = this.opts.arms || ["A1_actuated", "GreenWave_v2"];
    this.scen = this.opts.scenario || (M.F && M.F.state ? M.F.state.scenario : null);
    this.loaders = {};
    this.renderers = {};
    this.t = 0;
    this.playing = false;
    this.speed = 1;
    this.maxT = 0;
    this.raf = null;
    this.last = 0;
    this.waiting = false;
    this.alive = true;
    this.build();
  }

  SplitReplay.prototype.build = function () {
    var self = this;
    var panes = this.arms.map(function (arm) {
      var tint = TINT[arm] || "var(--bar-n)";
      return "<div class=\"pane\" data-arm=\"" + arm + "\">" +
        "<div class=\"pane-head\">" +
          "<div class=\"pane-name\"><i class=\"dot\" style=\"background:" + tint + "\"></i>" +
            arm + " <span class=\"lbl\">" + armLabel(arm) + "</span></div>" +
          "<span class=\"pane-live\" data-role=\"live\"></span>" +
          "<span class=\"pane-tag\" data-role=\"meta\"></span>" +
        "</div>" +
        "<canvas></canvas>" +
        "<div class=\"reticle\" aria-hidden=\"true\"></div><div class=\"veh-tip\" data-role=\"tip\"></div>" +
      "</div>";
    }).join("");

    this.host.innerHTML =
      "<div class=\"split\">" + panes + "</div>" +
      "<div class=\"transport\">" +
        "<button class=\"btn\" data-role=\"play\" aria-label=\"Play or pause\">Play</button>" +
        "<span class=\"time\" data-role=\"time\">00:00 / 00:00</span>" +
        "<div class=\"scrub\"><input type=\"range\" min=\"0\" max=\"100\" value=\"0\" step=\"0.25\" data-role=\"scrub\" aria-label=\"Playback position\"></div>" +
        "<div class=\"seg\" data-role=\"speed\">" +
          "<button data-speed=\"1\" class=\"on\">1x</button>" +
          "<button data-speed=\"2\">2x</button>" +
          "<button data-speed=\"5\">5x</button>" +
          "<button data-speed=\"20\">20x</button>" +
        "</div>" +
      "</div>" +
      "<div class=\"buffer\" data-role=\"buffer\" hidden><span class=\"spin\"></span><span data-role=\"buffer-text\"></span></div>" +
      "<div class=\"hint mono\" data-role=\"seed\" style=\"margin-top:8px;font-size:11px\"></div>";

    this.playBtn = this.host.querySelector("[data-role=play]");
    this.timeEl = this.host.querySelector("[data-role=time]");
    this.scrub = this.host.querySelector("[data-role=scrub]");
    this.bufferEl = this.host.querySelector("[data-role=buffer]");
    this.bufferText = this.host.querySelector("[data-role=buffer-text]");
    this.seedEl = this.host.querySelector("[data-role=seed]");
    this.speedBox = this.host.querySelector("[data-role=speed]");

    var canvases = this.host.querySelectorAll(".pane canvas");
    var metas = this.host.querySelectorAll("[data-role=meta]");
    var seedBits = [];

    this.live = [];
    this.arms.forEach(function (arm, i) {
      var loader = new M.Replay.Loader(arm, self.scen);
      self.loaders[arm] = loader;
      var meta = loader.meta;
      if (meta) {
        self.live.push(arm);
        /* the spillback ring is off in the map: it drew a dashed circle on
           top of the queued cars, and the KPI card already reports safety */
        self.renderers[arm] = new M.Renderer(canvases[i], { spillback: false });
        self.renderers[arm].armId = arm;
        self.bindTip(arm, canvases[i]);
        metas[i].textContent = "seed " + meta.seed + " | " + meta.frames + " s";
        if (meta.median_seed_of && meta.median_seed_of.length) {
          seedBits.push(arm + ": median of " + meta.median_seed_of.length + " test seeds (seed " + meta.seed + ")");
        }
        if (meta.status !== "live") metas[i].textContent += " | demo";
      } else {
        metas[i].textContent = "no replay";
        var paneEl = canvases[i].parentNode;
        if (paneEl) {
          paneEl.classList.add("pane-missing");
          var note = document.createElement("div");
          note.className = "pane-empty";
          note.innerHTML = "<b>No replay for " + arm + " in this seed</b><span>Only some arm and seed pairs were exported" + seedsWithReplays() + ". The other side still plays when it has a replay; pick a different seed or arm to compare two.</span>";
          paneEl.appendChild(note);
        }
      }
      loader.on(function (type, idx) { self.onLoaderEvent(arm, type, idx); });
    });

    this.seedEl.textContent = seedBits.length ? seedBits.join("  ·  ") + "  ·  SIMULATION" : "SIMULATION - recorded replay";
    this.maxT = this.live.length ? Math.min.apply(null, this.live.map(function (a) {
      var m = self.loaders[a].meta; return m ? m.frames - 1 : 0;
    })) : 0;
    this.scrub.max = this.maxT;

    this.playBtn.addEventListener("click", function () { self.toggle(); });
    this.scrub.addEventListener("input", function () {
      self.seek(parseFloat(self.scrub.value), false);
    });
    this.speedBox.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-speed]");
      if (!b) return;
      self.speed = parseFloat(b.getAttribute("data-speed"));
      Array.prototype.forEach.call(self.speedBox.children, function (c) { c.classList.toggle("on", c === b); });
    });
    this.onResize = function () {
      Object.keys(self.renderers).forEach(function (k) { self.renderers[k].resize(); });
      self.draw();
    };
    window.addEventListener("resize", this.onResize);

    var n = 0;
    var total = this.live.length;
    if (!total) { this.updateTime(); return; }
    this.live.forEach(function (arm) {
      self.loaders[arm].ensure(0, function () {
        n++;
        if (n >= total) { self.warmStart(); }
      });
    });
    this.updateTime();
  };

  /* Recordings start with an empty network, so open on a warm frame. */
  SplitReplay.prototype.warmStart = function () {
    /* motion is always on: the animation must show in every browser, not just here */
  var reduce = false;
    this.t = this.maxT > 120 ? 60 : 0;
    this.draw();
    this.updateTime();
    if (!reduce && this.opts.autoplay !== false) this.resume();
  };

  /* Hover tooltip. offsetX/offsetY are CSS pixels and the renderer stores its
     hit points in CSS pixels too, so Retina/4K backing-store scaling cannot
     shift the tooltip away from the vehicle. */
  SplitReplay.prototype.bindTip = function (arm, canvas) {
    var self = this;
    var tip = canvas.parentNode.querySelector("[data-role=tip]");
    if (!tip) return;
    var ret = canvas.parentNode.querySelector(".reticle");
    canvas.addEventListener("pointermove", function (e) {
      var rect = canvas.getBoundingClientRect();
      var x = (e.clientX - rect.left) * (canvas.clientWidth / (rect.width || 1));
      var y = (e.clientY - rect.top) * (canvas.clientHeight / (rect.height || 1));
      /* the reticle is a child of the pane, not of the canvas, and the pane
         carries the head above the canvas plus a 1px border - measuring from
         the pane instead of the canvas is what centres the ring on the
         pointer */
      if (ret) {
        var host = ret.offsetParent || canvas.parentNode || canvas;
        var pr = host.getBoundingClientRect();
        ret.style.left = (e.clientX - pr.left - host.clientLeft) + "px";
        ret.style.top = (e.clientY - pr.top - host.clientTop) + "px";
        ret.classList.add("on");
      }
      var h = self.renderers[arm] && self.renderers[arm].hit(x, y);
      if (!h) { tip.classList.remove("on"); return; }
      var kmh = Math.round(h.sp * 3.6);
      var state = h.sp < 0.6 ? "queued" : "moving";
      tip.innerHTML = "<b>" + (TYPE[h.type] || "Vehicle") + "</b><br><span class=\"muted\">" + kmh + " km/h &middot; " + state + "</span>";
      tip.style.left = "0px";
      tip.style.top = "0px";
      tip.classList.add("on");
      var bw = canvas.clientWidth, bh = canvas.clientHeight;
      var tw = tip.offsetWidth, th = tip.offsetHeight;
      var left = Math.min(Math.max(6, x + 14), Math.max(6, bw - tw - 6));
      var top = Math.min(Math.max(6, y + 14), Math.max(6, bh - th - 6));
      tip.style.left = left + "px";
      tip.style.top = top + "px";
    });
    canvas.addEventListener("pointerleave", function () {
      tip.classList.remove("on");
      if (ret) ret.classList.remove("on");
    });
  };

  SplitReplay.prototype.onLoaderEvent = function (arm, type, idx) {
    if (type === "error") {
      this.bufferText.textContent = "chunk " + idx + " failed to load for " + arm;
      return;
    }
    if (this.waiting && this.readyAt(this.t)) this.resume();
    this.draw();
  };

  SplitReplay.prototype.readyAt = function (t) {
    var self = this;
    return this.live.length ? this.live.every(function (a) { return self.loaders[a].isReady(t); }) : false;
  };

  /* Playback position is safe only when both arms have the chunk in memory. */
  SplitReplay.prototype.seek = function (t, keepPlaying) {
    var self = this;
    if (t < 0) t = 0;
    if (t > this.maxT) t = this.maxT;
    this.t = t;
    if (!this.readyAt(t)) {
      this.pause();
      this.waiting = true;
      var idxs = this.live.map(function (a) { return self.loaders[a].chunkOf(t); });
      this.bufferEl.hidden = false;
      this.bufferText.textContent = "buffering chunk " + (idxs[0] + 1) + " of " + (this.loaders[this.arms[0]].nchunks) + " - playback paused";
      this.live.forEach(function (a, i) { self.loaders[a].ensure(idxs[i], null); });
    } else if (keepPlaying) {
      this.resume();
    }
    this.draw();
    this.updateTime();
  };

  SplitReplay.prototype.resume = function () {
    this.waiting = false;
    this.bufferEl.hidden = true;
    if (this.t >= this.maxT) this.t = 0;
    this.playing = true;
    this.playBtn.textContent = "Pause";
    this.tick();
  };

  SplitReplay.prototype.pause = function () {
    this.playing = false;
    this.playBtn.textContent = "Play";
  };

  SplitReplay.prototype.toggle = function () {
    if (this.playing) { this.pause(); return; }
    this.resume();
  };

  SplitReplay.prototype.tick = function () {
    var self = this;
    if (!this.alive) return;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = null; }
    this.last = 0;
    function step(ts) {
      if (!self.alive) return;
      if (!self.playing) return;
      if (!self.last) self.last = ts;
      var dt = Math.min(0.25, (ts - self.last) / 1000);
      self.last = ts;
      var next = self.t + dt * self.speed;
      if (next >= self.maxT) {
        self.t = self.maxT;
        self.pause();
        self.draw();
        self.updateTime();
        return;
      }
      if (!self.readyAt(next)) {
        self.t = next;
        self.pause();
        self.waiting = true;
        self.bufferEl.hidden = false;
        self.bufferText.textContent = "loading next chunk - playback paused";
        self.arms.forEach(function (a) { self.loaders[a].ensure(self.loaders[a].chunkOf(next), null); });
        return;
      }
      self.t = next;
      /* Opportunistically prefetch the next chunk before it is needed. */
      self.live.forEach(function (a) {
        var L = self.loaders[a];
        var ci = L.chunkOf(self.t);
        var within = self.t - ci * L.chunkFrames;
        if (within > L.chunkFrames - 45) L.ensure(ci + 1, null);
      });
      self.draw();
      self.updateTime();
      self.raf = requestAnimationFrame(step);
    }
    this.raf = requestAnimationFrame(step);
  };

  SplitReplay.prototype.draw = function () {
    var self = this;
    this.arms.forEach(function (a) {
      var R = self.renderers[a];
      if (!R) return;
      var L = self.loaders[a];
      var idx = Math.floor(self.t);
      var alpha = Math.max(0, Math.min(1, self.t - idx));
      var fr = L.frameAt(idx);
      /* Sub-second interpolation: the replay is recorded at 1 Hz but the
         canvas runs at 60 fps, so tween each car along its recorded path.
         Standing cars are never tweened (see Renderer.vehicles). */
      if (fr && fr.kpi) {
        var box = self.host.querySelector(".pane[data-arm='" + a + "'] [data-role=live]");
        if (box) {
          var w = fr.kpi.avg_wait_s;
          box.textContent = (w === null || w === undefined ? "" : "wait " + w.toFixed(1) + " s · ") +
            ((fr.veh && fr.veh.length) || 0) + " on grid";
        }
      }
      R.draw(fr, {
        tag: "SIMULATION",
        alpha: alpha,
        next: alpha > 0.002 ? L.frameAt(idx + 1) : null,
        prev: idx > 0 ? L.frameAt(idx - 1) : null
      });
    });
  };

  SplitReplay.prototype.updateTime = function () {
    this.timeEl.textContent = mmss(this.t) + " / " + mmss(this.maxT);
    var pct = this.maxT ? (this.t / this.maxT) * 100 : 0;
    this.scrub.value = this.t;
    this.scrub.style.setProperty("--progress", pct.toFixed(2) + "%");
  };

  SplitReplay.prototype.setScenario = function () {
  };

  SplitReplay.prototype.destroy = function () {
    this.alive = false;
    this.pause();
    if (this.raf) cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    this.host.innerHTML = "";
  };

  M.SplitReplay = SplitReplay;
})(window.M3);
