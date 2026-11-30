window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  /* ---- map geometry, in world metres ---------------------------------
     These MUST match tools/build_site_data.py, which positions the demo
     traffic with the same numbers:
       ROAD_M   painted roadbed width
       LANE_M   centre of one direction's lane - a quarter of the road, so
                every vehicle sits exactly half way to its own curb
       BAR_M    painted stop bar, just outside the junction box
       CAR_L/CAR_W  vehicle footprint, a fixed fraction of the road, so a
                car is always the same size relative to its lane at any zoom
     Everything painted is multiplied by the live map scale, so the whole
     picture grows and shrinks together and nothing drifts off its lane. */
  var ROAD_M = 62;
  var LANE_M = ROAD_M / 4;
  var BAR_M = ROAD_M / 2 + 6;
  var BAR_HALF = ROAD_M / 2;
  var CAR_L = 21.6;
  var CAR_W = ROAD_M * 0.28;
  var MIN_GAP_M = 13.2;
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
    var h = c.clientHeight || Math.round(w / 1.38);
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
    var aw = Math.max(1, this.w - pad * 2);
    var ah = Math.max(1, this.h - pad * 2);
    /* One scale for both axes - stretching a street grid reads as
       distortion. A square map in a wide pane would leave big letterbox
       margins, so the viewport is cropped to the canvas aspect instead and
       the roads simply run off the edge of the frame. */
    var vw = gw, vh = gw * (ah / aw);
    if (vh > gh) { vh = gh; vw = gh * (aw / ah); }
    this.scale = Math.min(aw / vw, ah / vh);
    this.scaleX = this.scaleY = this.scale;
    this.cx = (b[0] + b[2]) / 2;
    this.cy = (b[1] + b[3]) / 2;
  };

  Renderer.prototype.p = function (x, y) {
    return [
      this.w / 2 + (x - this.cx) * this.scaleX,
      this.h / 2 + (y - this.cy) * this.scaleY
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
      /* flat caps: a road that leaves the frame ends flush with the edge
         instead of bulging a round nose into view */
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
    }

    var roadPx = ROAD_M * this.scale;
    if (!c.dark) {
      ctx.save();
      ctx.translate(0, 1.5);
      ctx.strokeStyle = "rgba(15, 23, 42, .055)";
      ctx.lineWidth = roadPx + 5;
      paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
      ctx.restore();
    }
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = roadPx + 3;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
    ctx.strokeStyle = c.road;
    ctx.lineWidth = roadPx;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });

    ctx.save();
    ctx.setLineDash([6, 9]);
    ctx.strokeStyle = c.lane;
    ctx.lineWidth = 1;
    ctx.globalAlpha = c.dark ? 0.5 : 0.75;
    paths.forEach(function (pt) { trace(pt); ctx.stroke(); });
    ctx.restore();
  };

  /* Junction pads hide the seams where edges meet. One roadbed across plus
     the road's own edge line, so the curb runs round the corner without a
     notch, and the pad still stops short of the stop bars outside it. */
  Renderer.prototype.pads = function () {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {};
    var half = (ROAD_M / 2) * self.scale;
    var rim = half + 1.5;
    Object.keys(j).forEach(function (id) {
      var q = self.p(j[id][0], j[id][1]);
      ctx.beginPath();
      ctx.roundRect(q[0] - rim, q[1] - rim, rim * 2, rim * 2, 5);
      ctx.fillStyle = c.edge;
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(q[0] - half, q[1] - half, half * 2, half * 2, 4);
      ctx.fillStyle = c.road;
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  };

  /* White stop bars BAR_M before every junction, one per approach. Each bar
     spans only the half of the road that is coming towards the junction:
     from the centre line out to the curb. Derived from the edge geometry,
     so it follows any recorded network. */
  Renderer.prototype.stopBars = function () {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {}, edges = this.geo.edges || {};
    var jids = Object.keys(j);

    function bar(jx, jy, vx, vy) {
      var a = self.p(jx, jy);
      var b = self.p(jx + vx * BAR_M, jy + vy * BAR_M);
      var sx = b[0] - a[0], sy = b[1] - a[1];
      var sl = Math.hypot(sx, sy) || 1;
      /* u points away from the junction; the traffic that this bar holds
         back drives the other way, so its lane is on the right of travel,
         which is (u.y, -u.x) on screen. */
      var ux = sx / sl, uy = sy / sl;
      var px = uy, py = -ux;
      var half = BAR_HALF * self.scale;
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] + px * half, b[1] + py * half);
      ctx.lineCap = "butt";
      /* On dark asphalt the bar is white. On the light theme the road is
         white too, so the same bar turns dark ink - either way it is the
         paint that reads against the road. */
      ctx.strokeStyle = alpha(c.ink, c.dark ? 0.5 : 0.2);
      ctx.lineWidth = c.dark ? 4.6 : 4.2;
      ctx.stroke();
      ctx.strokeStyle = c.dark ? "#FFFFFF" : alpha(c.ink, 0.72);
      ctx.lineWidth = c.dark ? 2.8 : 2.6;
      ctx.stroke();
    }

    Object.keys(edges).forEach(function (id) {
      var sh = edges[id].shape || [];
      if (sh.length < 2) return;
      [0, sh.length - 1].forEach(function (idx) {
        var pt = sh[idx];
        var other = idx === 0 ? sh[1] : sh[sh.length - 2];
        for (var k = 0; k < jids.length; k++) {
          var jx = j[jids[k]][0], jy = j[jids[k]][1];
          if (Math.abs(pt[0] - jx) > 0.8 || Math.abs(pt[1] - jy) > 0.8) continue;
          var vx = other[0] - pt[0], vy = other[1] - pt[1];
          var vl = Math.hypot(vx, vy) || 1;
          bar(jx, jy, vx / vl, vy / vl);
        }
      });
    });
  };

  /* Signal head: four spokes, one per approach (N, E, S, W). The approach
     that holds the green lights up, the rest stay grey, and a yellow shows
     as the amber spoke before it hands over. Seconds-to-change comes from
     the frame, never from the clock in the browser. */
  Renderer.prototype.signals = function (frame) {
    var ctx = this.ctx, self = this, c = palette();
    var j = this.geo.junctions || {};
    var fam = window.getComputedStyle(document.body).fontFamily || "sans-serif";

    Object.keys(j).forEach(function (id) {
      var xy = j[id];
      var q = self.p(xy[0], xy[1]);
      var st = (frame.tls && frame.tls[id]) || null;
      var arm = st && st.arm;                 // "N" | "E" | "S" | "W" | null
      var yellow = st && st.state === "y";
      var rem = st && typeof st.remaining === "number" && isFinite(st.remaining)
        ? Math.max(0, Math.round(st.remaining)) : null;

      var W = rem === null ? 28 : 52, H = 21;
      var x0 = q[0] + 13, y0 = q[1] - 46;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x0, y0, W, H, 5);
      ctx.fillStyle = alpha(c.chip, 0.96);
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.lineWidth = 1;
      ctx.stroke();

      var hx = x0 + 10, hy = y0 + H / 2;
      [[0, -1, "N"], [1, 0, "E"], [0, 1, "S"], [-1, 0, "W"]].forEach(function (d) {
        var live = arm === d[2];
        ctx.beginPath();
        ctx.lineWidth = 3.6;
        ctx.lineCap = "round";
        ctx.moveTo(hx + d[0] * 2.0, hy + d[1] * 2.0);
        ctx.lineTo(hx + d[0] * 7.2, hy + d[1] * 7.2);
        ctx.strokeStyle = live ? (yellow ? c.queue : c.evp) : alpha(c.edge, 0.55);
        ctx.stroke();
      });
      if (arm) {
        /* a dot on the lit spoke: colour alone is never the only cue */
        ctx.beginPath();
        ctx.arc(hx + (arm === "E" ? 7.2 : arm === "W" ? -7.2 : 0),
                hy + (arm === "S" ? 7.2 : arm === "N" ? -7.2 : 0), 1.7, 0, Math.PI * 2);
        ctx.fillStyle = yellow ? c.queue : c.evp;
        ctx.fill();
      }
      ctx.lineCap = "butt";
      ctx.lineWidth = 1;

      if (rem !== null) {
        ctx.fillStyle = yellow ? c.queue : c.ink;
        ctx.font = "650 9.5px " + fam;
        ctx.textAlign = "right";
        ctx.fillText(String(rem), x0 + W - 5, y0 + 14.5);
        ctx.textAlign = "start";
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
      var ang = Math.atan2(Math.sin(rad) * self.scaleY, Math.cos(rad) * self.scaleX);
      /* the hatch fills the open asphalt this car is holding: one car
         length of gap behind it, inside its own lane */
      var L = (CAR_L / 2) * self.scale, Wd = (CAR_W / 2) * self.scale;
      var gapPx = MIN_GAP_M * self.scale;
      var x0 = -L - gapPx * 1.06, w = gapPx * 0.92, h = Wd * 1.55;
      ctx.save();
      ctx.translate(q[0], q[1]);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.roundRect(x0, -h / 2, w, h, 2);
      ctx.clip();
      ctx.beginPath();
      ctx.translate(x0, 0);
      ctx.strokeStyle = alpha(c.queue, 0.55);
      ctx.lineWidth = 1.3;
      for (var k = 0; k < w + h + 6; k += 4) {
        ctx.beginPath();
        ctx.moveTo(k, -h / 2 - 1);
        ctx.lineTo(k + h, h / 2 + 1);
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
        if (dx * dx + dy * dy < 70 * 70) near++;
      }
      if (near < 4) return;
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = alpha(c.blocked, 0.75);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(q[0], q[1], ROAD_M * 0.42 * self.scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  };

  function angLerp(a, b, k) {
    var d = ((b - a + 540) % 360) - 180;
    return a + d * k;
  }

  Renderer.prototype.vehicles = function (frame, t) {
    var ctx = this.ctx, self = this, c = palette();
    var veh = frame.veh || [];
    var a = this._alpha || 0;
    var nxt = null, prv = null;
    if (a > 0.001 && this._next && this._next.veh) {
      nxt = {};
      for (var n = 0; n < this._next.veh.length; n++) nxt[this._next.veh[n][0]] = this._next.veh[n];
    }
    if (this._prev && this._prev.veh) {
      prv = {};
      for (var m = 0; m < this._prev.veh.length; m++) prv[this._prev.veh[m][0]] = this._prev.veh[m];
    }
    this._hits = [];

    for (var i = 0; i < veh.length; i++) {
      var v = veh[i];
      var type = v[1], x = v[2], y = v[3], deg = v[4], sp = v[5];
      var brake = false;

      if (nxt && nxt[v[0]]) {
        var nx = nxt[v[0]];
        /* A car that is standing still in both frames gets no interpolation
           at all, so it cannot shimmer between samples. */
        if (sp > 0.15 || nx[5] > 0.15) {
          x += (nx[2] - x) * a;
          y += (nx[3] - y) * a;
          deg = angLerp(deg, nx[4], a);
        }
      }
      if (prv && prv[v[0]] && prv[v[0]][5] > sp + 0.9 && sp > 0.1) brake = true;

      var ang = deg * Math.PI / 180;
      var q = self.p(x, y);
      if (q[0] < -20 || q[0] > self.w + 20 || q[1] < -20 || q[1] > self.h + 20) continue;
      var dx = Math.cos(ang) * self.scaleX, dy = Math.sin(ang) * self.scaleY;
      var len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      /* a bus is a bit longer and wider than a car, but both are drawn as a
         fixed fraction of the lane so the spacing in the data stays true */
      var L = (CAR_L / 2) * self.scale * (type === 1 ? 1.3 : 1);
      var Wd = (CAR_W / 2) * self.scale * (type === 1 ? 1.06 : 1);
      var col = type === 2 ? c.evp : (type === 1 ? c.bus : c.veh);

      this._hits.push({ x: q[0], y: q[1], type: type, sp: sp, arm: this.armId });

      if (type === 2) {
        var phase = ((t * 1.1) % 2) / 2;
        ctx.beginPath();
        ctx.arc(q[0], q[1], L * 0.9 + phase * L * 2.2, 0, Math.PI * 2);
        ctx.strokeStyle = alpha(c.evp, 0.5 * (1 - phase));
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (sp > 1) {
        var trail = Math.min(L * 1.7, sp * 1.2 * self.scale);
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
      ctx.roundRect(-L, -Wd, L * 2, Wd * 2, Wd * 0.4);
      ctx.fill();
      /* a hairline border keeps a car readable against a white road and
         against the car in front of it */
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = alpha(c.dark ? "#0B1220" : "#0F172A", c.dark ? 0.55 : 0.34);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      /* brake lights flare while the car is shedding speed */
      if (brake) {
        ctx.fillStyle = alpha(c.blocked, 0.28);
        ctx.beginPath();
        ctx.roundRect(-L - 1.6, -Wd, 2.4, Wd * 2, 1);
        ctx.fill();
        ctx.fillStyle = c.blocked;
        ctx.beginPath();
        ctx.arc(-L + 1.2, -Wd * 0.62, Math.max(1, Wd * 0.2), 0, Math.PI * 2);
        ctx.arc(-L + 1.2, Wd * 0.62, Math.max(1, Wd * 0.2), 0, Math.PI * 2);
        ctx.fill();
      }

      if (type === 2) {
        var u = Wd * 0.34;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(-u / 2, -Wd * 0.55, u, Wd * 1.1);
        ctx.fillRect(-Wd * 0.55, -u / 2, Wd * 1.1, u);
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
        /* reach the neighbouring junction (250 m apart on this grid) but
           not the diagonal one, so the ribbon follows one street */
        if (dist > 275) continue;
        var q2 = self.p(to[0], to[1]);
        /* the ribbon rides in the lane that feeds this junction: on the
           right of the direction of travel, a quarter of the road out */
        var dxr = q[0] - q2[0], dyr = q[1] - q2[1];
        var dl = Math.hypot(dxr, dyr) || 1;
        var ox = (-dyr / dl) * LANE_M * self.scale;
        var oy = (dxr / dl) * LANE_M * self.scale;
        var ax = q[0] + ox, ay = q[1] + oy, bx = q2[0] + ox, by = q2[1] + oy;

        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = alpha(c.evp, 0.16);
        ctx.lineWidth = (ROAD_M / 2 - 3) * self.scale;
        ctx.lineCap = "round";
        ctx.stroke();

        var ang = Math.atan2(by - ay, bx - ax);
        for (var n = 0; n < 3; n++) {
          var f = ((t * 0.28 + n / 3) % 1);
          var px = bx + (ax - bx) * f;
          var py = by + (ay - by) * f;
          chevron(ctx, px, py, ang + Math.PI, 3.4, alpha(c.evp, 0.75));
        }
      }

      var r = ROAD_M * 0.42 * self.scale + ((t * 24) % 20) * self.scale;
      ctx.beginPath();
      ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
      ctx.strokeStyle = alpha(c.evp, 0.42);
      ctx.lineWidth = 2;
      ctx.stroke();

      var label = "EVP " + id;
      ctx.font = "600 9px " + (window.getComputedStyle(document.body).fontFamily || "sans-serif");
      var tw = ctx.measureText(label).width;
      ctx.beginPath();
      ctx.roundRect(q[0] + 12, q[1] + ROAD_M * 0.28 * self.scale, tw + 12, 16, 5);
      ctx.fillStyle = c.chip;
      ctx.fill();
      ctx.strokeStyle = alpha(c.evp, 0.5);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = c.evp;
      ctx.textAlign = "left";
      ctx.fillText(label, q[0] + 18, q[1] + ROAD_M * 0.28 * self.scale + 11);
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

    this._alpha = (opts && opts.alpha) || 0;
    this._next = (opts && opts.next) || null;
    this._prev = (opts && opts.prev) || null;

    this.roads();
    this.stopBars();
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
    var best = null, bestD = 14 * 14;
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
