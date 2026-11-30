window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var COL = { car: "#A9BFDD", bus: "#FF9F1C", amb: "#00E5FF" };
  var ROAD = "#151F31", ROAD_EDGE = "#22304A", LANE = "#31445F";
  var SQUASH = 0.7;

  function Renderer(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = opts || {};
    this.geo = M.GEO || {};
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.resize();
  }

  Renderer.prototype.resize = function () {
    var c = this.canvas;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = c.clientWidth || 480;
    var h = c.clientHeight || Math.round(w * 11 / 16);
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fit();
  };

  Renderer.prototype.fit = function () {
    var b = this.geo.bounds || [-250, -250, 500, 500];
    var gw = Math.max(1, b[2] - b[0]);
    var gh = Math.max(1, b[3] - b[1]);
    var pad = 20;
    var sx = (this.w - pad * 2) / gw;
    var sy = (this.h - pad * 2) / (gh * SQUASH);
    this.scale = Math.min(sx, sy);
    this.cx = (b[0] + b[2]) / 2;
    this.cy = (b[1] + b[3]) / 2;
  };

  Renderer.prototype.p = function (x, y) {
    return [
      this.w / 2 + (x - this.cx) * this.scale,
      this.h / 2 + (y - this.cy) * this.scale * SQUASH
    ];
  };

  Renderer.prototype.clear = function () {
    var ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    var g = ctx.createRadialGradient(this.w / 2, 0, 0, this.w / 2, 0, this.h);
    g.addColorStop(0, "rgba(23,34,54,.85)");
    g.addColorStop(1, "rgba(7,10,17,.95)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  };

  Renderer.prototype.roads = function () {
    var ctx = this.ctx, self = this;
    var edges = this.geo.edges || {};
    Object.keys(edges).forEach(function (id) {
      var e = edges[id];
      var shape = e.shape || [];
      if (shape.length < 2) return;
      var pt = shape.map(function (p) { return self.p(p[0], p[1]); });
      ctx.beginPath();
      ctx.moveTo(pt[0][0], pt[0][1]);
      for (var i = 1; i < pt.length; i++) ctx.lineTo(pt[i][0], pt[i][1]);
      ctx.lineCap = "round";
      ctx.strokeStyle = ROAD;
      ctx.lineWidth = 15;
      ctx.stroke();
      ctx.strokeStyle = ROAD_EDGE;
      ctx.lineWidth = 16;
      ctx.globalAlpha = 0.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ROAD;
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.setLineDash([7, 9]);
      ctx.strokeStyle = LANE;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    });
  };

  Renderer.prototype.signals = function (frame) {
    var ctx = this.ctx, self = this;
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
      ctx.fillStyle = "rgba(9,13,22,.95)";
      ctx.strokeStyle = "#2A3A55";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-9, -9, 18, 18, 4);
      ctx.fill();
      ctx.stroke();

      var barCol = yellow ? "#FF9F1C" : (greenNS || greenEW ? "#00E5FF" : "#41536E");
      ctx.fillStyle = barCol;
      if (greenEW) { ctx.fillRect(-7, -2, 14, 4); }
      else if (greenNS) { ctx.fillRect(-2, -7, 4, 14); }
      else if (yellow) {
        ctx.globalAlpha = .8;
        ctx.fillRect(-6, -1.5, 12, 3);
        ctx.globalAlpha = 1;
      }
      if (st && !yellow) {
        ctx.fillStyle = "rgba(0,229,255,.10)";
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
  };

  Renderer.prototype.vehicles = function (frame, t) {
    var ctx = this.ctx, self = this;
    var veh = frame.veh || [];
    ctx.save();
    for (var i = 0; i < veh.length; i++) {
      var v = veh[i];
      var type = v[1], x = v[2], y = v[3], ang = v[4] * Math.PI / 180, sp = v[5];
      var q = self.p(x, y);
      if (q[0] < -20 || q[0] > self.w + 20 || q[1] < -20 || q[1] > self.h + 20) continue;
      var dx = Math.cos(ang), dy = Math.sin(ang) * SQUASH;
      var len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      var L = type === 1 ? 7 : 4.6, Wd = type === 1 ? 3.6 : 2.6;
      var col = type === 2 ? COL.amb : (type === 1 ? COL.bus : COL.car);

      if (type === 2) {
        var phase = ((t * 1.1) % 2) / 2;
        ctx.beginPath();
        ctx.arc(q[0], q[1], 6 + phase * 16, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(0,229,255," + (0.55 * (1 - phase)).toFixed(3) + ")";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (sp > 1) {
        var trail = Math.min(14, sp * 0.9);
        ctx.beginPath();
        ctx.moveTo(q[0] - dx * trail, q[1] - dy * trail);
        ctx.lineTo(q[0], q[1]);
        ctx.strokeStyle = type === 2 ? "rgba(0,229,255,.45)" : "rgba(169,191,221,.16)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(q[0], q[1]);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = col;
      ctx.globalAlpha = sp < 0.6 ? 0.85 : 1;
      ctx.beginPath();
      ctx.roundRect(-L, -Wd, L * 2, Wd * 2, Wd);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    ctx.restore();
  };

  Renderer.prototype.evp = function (frame, t) {
    var ctx = this.ctx, self = this;
    var j = this.geo.junctions || {};
    var list = frame.evp || [];
    for (var i = 0; i < list.length; i++) {
      var id = list[i];
      if (!j[id]) continue;
      var q = self.p(j[id][0], j[id][1]);
      var r = 18 + ((t * 26) % 22);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.beginPath();
      ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(0,229,255,.30)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(0,229,255,.95)";
      ctx.font = "9px ui-monospace,monospace";
      ctx.fillText("EVP " + id, q[0] + 12, q[1] - 12);
    }
  };

  Renderer.prototype.draw = function (frame, opts) {
    this.clear();
    if (!frame) {
      var ctx = this.ctx;
      ctx.fillStyle = "rgba(143,163,192,.55)";
      ctx.font = "12px ui-monospace,monospace";
      ctx.textAlign = "center";
      ctx.fillText("no replay frame loaded", this.w / 2, this.h / 2);
      ctx.textAlign = "start";
      return;
    }
    var t = frame.t;
    this.roads();
    this.evp(frame, t);
    this.signals(frame);
    this.vehicles(frame, t);

    var ctx2 = this.ctx;
    ctx2.fillStyle = "rgba(143,163,192,.5)";
    ctx2.font = "9px ui-monospace,monospace";
    ctx2.fillText((opts && opts.tag) || "SIMULATION", 10, this.h - 10);
  };

  M.Renderer = Renderer;
})(window.M3);
