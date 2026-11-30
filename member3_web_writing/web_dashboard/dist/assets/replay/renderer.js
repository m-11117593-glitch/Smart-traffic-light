window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var SQUASH = 0.7;
  var FB = {
    ground: "#F1F5F9", ground2: "#E8EEF7", road: "#FFFFFF", edge: "#CBD5E1", lane: "#CBD5E1",
    veh: "#64748B", bus: "#D97706", evp: "#2563EB", queue: "#D97706", blocked: "#E11D48",
    chip: "#FFFFFF", ink: "#334155"
  };

  /* Colours come from CSS custom properties so the canvas and the page
     can never disagree about what the theme is. */
  function palette() {
    var p = (M.theme && M.theme.palette && M.theme.palette()) || {};
    return {
      ground: p["map-ground"] || FB.ground,
      ground2: p["map-ground-2"] || FB.ground2,
      road: p.road || FB.road,
      edge: p["road-edge"] || FB.edge,
      lane: p.lane || FB.lane,
      veh: p.veh || FB.veh,
      bus: p["veh-bus"] || FB.bus,
      evp: p.evp || FB.evp,
      queue: p.queue || FB.queue,
      blocked: p.blocked || FB.blocked,
      chip: p["map-chip"] || FB.chip,
      ink: p["map-ink"] || FB.ink,
      dark: !!(M.theme && M.theme.get && M.theme.get() === "dark")
    };
  }

  function alpha(hex, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    var n = parseInt(m[1], 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

  function chevron(ctx, x, y, ang, size, col) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.8);
    ctx.lineTo(size * 0.45, 0);
    ctx.lineTo(-size, size * 0.8);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }

  function Renderer(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = opts || {};
    this.geo = M.GEO || {};
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this._hits = [];
    this.resize();
  }

  Renderer.prototype.resize = function () {
    var c = this.canvas;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = c.clientWidth || 480;
    var h = c.clientHeight || Math.round(w / 2.15);
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fit();
  };

  Renderer.prototype.contentBox = function () {
    var edges = this.geo.edges || {};
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    Object.keys(edges).forEach(function (id) {
      (edges[id].shape || []).forEach(function (p) {
        if (p[0] < b[0]) b[0] = p[0];
        if (p[1] < b[1]) b[1] = p[1];
        if (p[0] > b[2]) b[2] = p[0];
        if (p[1] > b[3]) b[3] = p[1];
      });
    });
    if (!isFinite(b[0]) || b[2] <= b[0]) return null;
    return b;
  };

  Renderer.prototype.fit = function () {
    var b = this.contentBox() || this.geo.bounds || [-250, -250, 500, 500];
    var gw = Math.max(1, b[2] - b[0]);
    var gh = Math.max(1, b[3] - b[1]);
    var pad = 16;
    /* one scale for both axes: stretching a street grid reads as distortion */
    this.scale = Math.min((this.w - pad * 2) / gw, (this.h - pad * 2) / (gh * SQUASH));
    this.scaleX = this.scaleY = this.scale;
    this.cx = (b[0] + b[2]) / 2;
    this.cy = (b[1] + b[3]) / 2;
  };

  Renderer.prototype.p = function (x, y) {
    return [
      this.w / 2 + (x - this.cx) * this.scaleX,
      this.h / 2 + (y - this.cy) * this.scaleY * SQUASH
    ];
  };

  Renderer.prototype.clear = function () {
    var ctx = this.ctx, c = palette();
    ctx.clearRect(0, 0, this.w, this.h);
    var g = ctx.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, c.ground);
    g.addColorStop(1, c.ground2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  };

  Renderer.prototype.roads = function () {
    var ctx = this.ctx, self = this, c = palette();
    var edges = this.geo.edges || {};
    var paths = [];

    Object.keys(edges).forEach(function (id) {
      var e = edges[id];
      var shape = e.shape || [];
      if (shape.length < 2) return;
      var pt = shape.map(function (p) { return self.p(p[0], p[1]); });
      paths.push(pt);
    });

    function trace(pt) {
      ctx.beginPath();
      ctx.moveTo(pt[0][0], pt[0][1]);
      for (var i = 1; i < pt.length; i++) ctx.lineTo(pt[i][0], pt[i][1]);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    }

    if (!c.dark) {
      ctx.save();
      ctx.translate(0, 1.5);
      ctx.strokeStyle = "rgba(15, 23, 42, .055)";
      ctx.lineWidth = 19;
      paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
      ctx.restore();
    }
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 17;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
    ctx.strokeStyle = c.road;
    ctx.lineWidth = 14;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });

    ctx.save();
    ctx.setLineDash([6, 9]);
    ctx.strokeStyle = c.lane;
    ctx.lineWidth = 1;
    ctx.globalAlpha = c.dark ? 0.5 : 0.75;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
    ctx.restore();
  };

  /* Junction pads hide the seams where edges meet. */
  Renderer.prototype.pads = function () {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {};
    Object.keys(j).forEach(function (id) {
      var q = self.p(j[id][0], j[id][1]);
      ctx.beginPath();
      ctx.roundRect(q[0] - 11, q[1] - 11, 22, 22, 5);
      ctx.fillStyle = c.road;
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  };

  Renderer.prototype.signals = function (frame) {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {};
    Object.keys(j).forEach(function (id) {
      var xy = j[id];
      var q = self.p(xy[0], xy[1]);
      var st = (frame.tls && frame.tls[id]) || null;
      var greenNS = st && st.phase === 0;
      var greenEW = st && st.phase === 2;
      var yellow = st && (st.phase === 1 || st.phase === 3);

      ctx.save();
      ctx.translate(q[0], q[1]);

      ctx.beginPath();
      ctx.roundRect(-9, -9, 18, 18, 5);
      ctx.fillStyle = c.chip;
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = 1;
      ctx.stroke();

      if (yellow) {
        ctx.fillStyle = c.queue;
        ctx.fillRect(-6, -1.5, 12, 3);
      } else if (greenEW) {
        ctx.fillStyle = c.evp;
        ctx.fillRect(-6.5, -2, 13, 4);
      } else if (greenNS) {
        ctx.fillStyle = c.evp;
        ctx.fillRect(-2, -6.5, 4, 13);
      } else {
        ctx.fillStyle = c.edge;
        ctx.beginPath();
        ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
  };

  /* Stopped traffic gets a hatched swath so "queued" reads without colour.
     Junction spillback gets a rose dashed ring. Both are derived from the
     recorded frame, never invented. */
  Renderer.prototype.queues = function (frame) {
    var ctx = this.ctx, self = this, c = palette();
    var veh = frame.veh || [];
    var stopped = [];

    for (var i = 0; i < veh.length; i++) {
      var v = veh[i];
      if (v[1] === 2 || v[5] >= 0.6) continue;
      stopped.push(v);
    }

    stopped.forEach(function (v) {
      var q = self.p(v[2], v[3]);
      var rad = v[4] * Math.PI / 180;
      var ang = Math.atan2(Math.sin(rad) * self.scaleY * SQUASH, Math.cos(rad) * self.scaleX);
      ctx.save();
      ctx.translate(q[0], q[1]);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.roundRect(-24, -4.5, 15, 9, 2);
      ctx.clip();
      ctx.beginPath();
      ctx.translate(-24, 0);
      ctx.strokeStyle = alpha(c.queue, 0.55);
      ctx.lineWidth = 1.3;
      for (var k = 0; k < 20; k += 4) {
        ctx.beginPath();
        ctx.moveTo(k, -5);
        ctx.lineTo(k + 5, 5);
        ctx.stroke();
      }
      ctx.restore();
    });

    var j = this.geo.junctions || {};
    Object.keys(j).forEach(function (id) {
      var xy = j[id];
      var q = self.p(xy[0], xy[1]);
      var near = 0;
      for (var i = 0; i < veh.length; i++) {
        var v = veh[i];
        if (v[5] >= 0.6) continue;
        var dx = v[2] - xy[0], dy = v[3] - xy[1];
        if (dx * dx + dy * dy < 55 * 55) near++;
      }
      if (near < 4) return;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = alpha(c.blocked, 0.75);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(q[0], q[1], 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  };

  Renderer.prototype.vehicles = function (frame, t) {
    var ctx = this.ctx, self = this, c = palette();
    var veh = frame.veh || [];
    this._hits = [];
    ctx.save();

    for (var i = 0; i < veh.length; i++) {
      var v = veh[i];
      var type = v[1], x = v[2], y = v[3], ang = v[4] * Math.PI / 180, sp = v[5];
      var q = self.p(x, y);
      if (q[0] < -20 || q[0] > self.w + 20 || q[1] < -20 || q[1] > self.h + 20) continue;
      var dx = Math.cos(ang) * self.scaleX, dy = Math.sin(ang) * self.scaleY * SQUASH;
      var len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      var L = type === 1 ? 6.2 : 4.4, Wd = type === 1 ? 3.1 : 2.4;
      var col = type === 2 ? c.evp : (type === 1 ? c.bus : c.veh);

      this._hits.push({ x: q[0], y: q[1], type: type, sp: sp, arm: this.armId });

      if (type === 2) {
        var phase = ((t * 1.1) % 2) / 2;
        ctx.beginPath();
        ctx.arc(q[0], q[1], 6 + phase * 16, 0, Math.PI * 2);
        ctx.strokeStyle = alpha(c.evp, 0.5 * (1 - phase));
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (sp > 1) {
        var trail = Math.min(14, sp * 0.9);
        ctx.beginPath();
        ctx.moveTo(q[0] - dx * trail, q[1] - dy * trail);
        ctx.lineTo(q[0], q[1]);
        ctx.strokeStyle = type === 2 ? alpha(c.evp, 0.4) : alpha(c.veh, 0.14);
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(q[0], q[1]);
      ctx.rotate(Math.atan2(dy, dx));
      if (!c.dark) {
        ctx.shadowColor = "rgba(15, 23, 42, .18)";
        ctx.shadowBlur = 3;
        ctx.shadowOffsetY = 1;
      }
      ctx.fillStyle = col;
      ctx.globalAlpha = sp < 0.6 ? 0.9 : 1;
      ctx.beginPath();
      ctx.roundRect(-L, -Wd, L * 2, Wd * 2, Wd * 0.45);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.globalAlpha = 1;

      if (type === 2) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(-0.6, -1.9, 1.2, 3.8);
        ctx.fillRect(-1.9, -0.6, 3.8, 1.2);
      }
      ctx.restore();
    }
    ctx.restore();
  };

  /* Blue priority corridor: a soft ribbon from the junction towards each
     neighbour, with chevrons marching inbound. */
  Renderer.prototype.evp = function (frame, t) {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {};
    var list = frame.evp || [];
    var ids = Object.keys(j);

    for (var i = 0; i < list.length; i++) {
      var id = list[i];
      if (!j[id]) continue;
      var from = j[id];
      var q = self.p(from[0], from[1]);

      for (var k = 0; k < ids.length; k++) {
        if (ids[k] === id) continue;
        var to = j[ids[k]];
        var ddx = to[0] - from[0], ddy = to[1] - from[1];
        var dist = Math.hypot(ddx, ddy);
        if (dist > 175) continue;
        var q2 = self.p(to[0], to[1]);
        ctx.beginPath();
        ctx.moveTo(q[0], q[1]);
        ctx.lineTo(q2[0], q2[1]);
        ctx.strokeStyle = alpha(c.evp, 0.16);
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.stroke();

        var ang = Math.atan2(q2[1] - q[1], q2[0] - q[0]);
        for (var n = 0; n < 3; n++) {
          var f = ((t * 0.28 + n / 3) % 1);
          var px = q2[0] + (q[0] - q2[0]) * f;
          var py = q2[1] + (q[1] - q2[1]) * f;
          chevron(ctx, px, py, ang + Math.PI, 3.4, alpha(c.evp, 0.75));
        }
      }

      var r = 17 + ((t * 24) % 20);
      ctx.beginPath();
      ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
      ctx.strokeStyle = alpha(c.evp, 0.42);
      ctx.lineWidth = 2;
      ctx.stroke();

      var label = "EVP " + id;
      ctx.font = "600 9px " + (window.getComputedStyle(document.body).fontFamily || "sans-serif");
      var tw = ctx.measureText(label).width;
      ctx.beginPath();
      ctx.roundRect(q[0] + 10, q[1] - 22, tw + 12, 16, 5);
      ctx.fillStyle = c.chip;
      ctx.fill();
      ctx.strokeStyle = alpha(c.evp, 0.5);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = c.evp;
      ctx.textAlign = "left";
      ctx.fillText(label, q[0] + 16, q[1] - 11);
    }
  };

  Renderer.prototype.draw = function (frame, opts) {
    var ctx = this.ctx, c = palette();
    this.clear();

    if (!frame) {
      ctx.fillStyle = c.ink;
      ctx.globalAlpha = 0.6;
      ctx.font = "500 12px " + (window.getComputedStyle(document.body).fontFamily || "sans-serif");
      ctx.textAlign = "center";
      ctx.fillText("no replay frame loaded", this.w / 2, this.h / 2);
      ctx.textAlign = "start";
      ctx.globalAlpha = 1;
      this._hits = [];
      return;
    }

    this.roads();
    this.pads();
    this.queues(frame);
    this.evp(frame, frame.t);
    this.signals(frame);
    this.vehicles(frame, frame.t);

    /* permanent simulation watermark */
    var tag = (opts && opts.tag) || "SIMULATION";
    ctx.font = "600 9px " + (window.getComputedStyle(document.body).fontFamily || "sans-serif");
    var tw = ctx.measureText(tag).width;
    ctx.beginPath();
    ctx.roundRect(8, this.h - 24, tw + 14, 16, 5);
    ctx.fillStyle = alpha(c.chip, 0.92);
    ctx.fill();
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.globalAlpha = 0.75;
    ctx.fillText(tag, 15, this.h - 13);
    ctx.globalAlpha = 1;
  };

  /* Nearest vehicle to a pointer position, in CSS pixels. */
  Renderer.prototype.hit = function (x, y) {
    var best = null, bestD = 12 * 12;
    for (var i = 0; i < this._hits.length; i++) {
      var h = this._hits[i];
      var dx = h.x - x, dy = h.y - y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = h; }
    }
    return best;
  };

  M.Renderer = Renderer;
})(window.M3);
