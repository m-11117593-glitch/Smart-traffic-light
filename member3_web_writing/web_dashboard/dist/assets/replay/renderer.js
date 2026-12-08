window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  /* ---- map geometry, in the network's own metres ---------------------
     These are the real numbers from grid2x2.net.xml, because the replay
     frames are in those units too: junctions 250 m apart, two 3.2 m lanes
     per direction - four lanes across every road. Painting them at any
     other width made neighbouring lanes land on top of each other and
     stacked the queues.
       ROAD_M     the whole road, both directions: 4 x 3.2 m
       LANE_W     one lane
       LANE_M     centre of a travel lane, as the replay reports positions
       LANE_EDGE  the dashed divider 3.2 m off the centre line
       CAR_L/CAR_W  a car; narrower than a lane, so it never straddles a
                    divider
     WIDEN stretches the road ACROSS only, never along it, so positions,
     lane order, queue gaps and stop lines all stay the recorded ones.
     Everything painted is multiplied by the live map scale, so the whole
     picture grows and shrinks together and nothing drifts off its lane. */
  var ROAD_M = 12.8;              /* true width: two 3.2 m lanes each way,
                                     so four lanes across every road */
  var LANE_W = ROAD_M / 4;        /* one lane, 3.2 m */
  var WIDEN = 1.18;                /* roads are drawn this much wider, so a
                                     street still reads on a small pane. It
                                     is applied across the road only, never
                                     along it: positions, lengths and queue
                                     gaps stay exactly the recorded ones. */
  var RW = ROAD_M * WIDEN;        /* the road as drawn */
  var LANE_M = LANE_W;            /* centre of a travel lane, as recorded */
  var LANE_EDGE = ROAD_M / 4;     /* dashed divider between the two lanes of
                                     one direction, 3.2 m off the centre */
  var BAR_HALF = ROAD_M / 2;      /* a stop bar covers one direction */
  var CAR_L = 5.2;                /* a car, the way the sim reports it: with
                                     stopped traffic 7 m apart this leaves a
                                     visible gap, so a jam reads as cars and
                                     not as one long bar */
  var CAR_W = 2.4;                /* under a 3.2 m lane, so a car never
                                     touches either lane divider */
  var MIN_GAP_M = 3.2;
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

  /* Road centre lines, straight from the junctions: a vehicle is always
     within half a road of one of them. Used only to widen the road across
     itself when it is drawn - never to move anything along it. */
  Renderer.prototype.axes = function () {
    if (this._ax) return this._ax;
    var j = this.geo.junctions || {}, xs = {}, ys = {};
    Object.keys(j).forEach(function (id) {
      xs[Math.round(j[id][0] * 10) / 10] = 1;
      ys[Math.round(j[id][1] * 10) / 10] = 1;
    });
    this._ax = {
      xs: Object.keys(xs).map(Number),
      ys: Object.keys(ys).map(Number)
    };
    return this._ax;
  };

  /* Distance from a junction centre to a point, for the nearest junction,
     or Infinity when the point is nowhere near one. */
  Renderer.prototype.junctionDist = function (x, y) {
    var j = this.geo.junctions || {}, best = Infinity;
    for (var k in j) {
      if (!Object.prototype.hasOwnProperty.call(j, k)) continue;
      var d = Math.hypot(x - j[k][0], y - j[k][1]);
      if (d < best) best = d;
    }
    return best;
  };

  /* The road centre for a world point: the cross-road coordinate snapped
     onto the nearest road centre line, the along-road one left alone. The
     edge shapes in the network file run down a LANE, not down the middle of
     the road, so painting the roadbed straight onto them put the asphalt
     half a road off the cars. */
  Renderer.prototype.centreOf = function (x, y) {
    var a = this.axes(), best = Infinity, kind = null, c = 0, v, d;
    for (var i = 0; i < a.ys.length; i++) {
      v = a.ys[i]; d = Math.abs(y - v);
      if (d < best) { best = d; kind = "y"; c = v; }
    }
    for (var k = 0; k < a.xs.length; k++) {
      v = a.xs[k]; d = Math.abs(x - v);
      if (d < best) { best = d; kind = "x"; c = v; }
    }
    if (!kind || best > ROAD_M) return [x, y];
    return kind === "y" ? [x, c] : [c, y];
  };

  /* Snap a whole edge shape to its own road centre. centreOf() picks the
     nearest axis line to each point on its own, which is wrong for a shape
     that stops 10.4 m short of a junction: there the junction's CROSS line
     is nearer than its own road's line, so the end point jumps 4.8 m
     sideways and the roadbed comes out as a diagonal that bends into the
     box. Taking the direction from the shape itself and snapping only the
     CROSS coordinate keeps every edge dead straight. */
  Renderer.prototype.roadCentre = function (shape) {
    var a = this.axes();
    var p0 = shape[0], p1 = shape[shape.length - 1];
    var vertical = Math.abs(p1[1] - p0[1]) >= Math.abs(p1[0] - p0[0]);
    var list = vertical ? a.xs : a.ys;
    return shape.map(function (p) {
      var val = vertical ? p[0] : p[1], best = Infinity, hit = null;
      for (var i = 0; i < list.length; i++) {
        var d = Math.abs(val - list[i]);
        if (d < best) { best = d; hit = list[i]; }
      }
      if (hit === null || best > ROAD_M) return [p[0], p[1]];
      return vertical ? [hit, p[1]] : [p[0], hit];
    });
  };

  /* Where the MIDDLE of a car sits in screen pixels. SUMO reports the
     FRONT bumper, so a car drawn straight onto that point has its nose half
     a car length further into the junction than it really is - which is
     what made a standing queue look like it was parked in the crossing.
     Shift it back along its own heading, in the road's own metres. */
  Renderer.prototype.point = function (v) {
    /* heading is degrees clockwise from NORTH, and world y runs north, so
       the direction the car points is (sin, cos) - not the canvas angle,
       which lives in the y-down screen frame */
    var th = v[4] * Math.PI / 180;
    var half = (CAR_L * (v[1] === 1 ? 1.3 : 1)) / 2;
    var w = this.wx(v[2] - Math.sin(th) * half, v[3] - Math.cos(th) * half);
    return this.p(w[0], w[1]);
  };

  /* World point -> world point with the cross-road offset stretched by
     WIDEN. Along-road coordinates come out untouched, so a queue that is
     7 m apart on the road stays 7 m apart on screen. */
  Renderer.prototype.wx = function (x, y) {
    var a = this.axes(), best = Infinity, kind = null, c = 0, v, d;
    for (var i = 0; i < a.ys.length; i++) {
      v = a.ys[i]; d = Math.abs(y - v);
      if (d < best) { best = d; kind = "y"; c = v; }
    }
    for (var k = 0; k < a.xs.length; k++) {
      v = a.xs[k]; d = Math.abs(x - v);
      if (d < best) { best = d; kind = "x"; c = v; }
    }
    if (!kind || best > ROAD_M) return [x, y];
    if (kind === "y") return [x, c + (y - c) * WIDEN];
    return [c + (x - c) * WIDEN, y];
  };

  /* The pane is framed the way the old dashboard framed it: about two
     blocks across, so the four middle junctions fill the picture and the
     roads that leave the frame are cut flush by the canvas edge. The window
     always keeps the canvas aspect, so one scale serves both axes and the
     grid is never stretched. A small pane already shows less than this, so
     the map only ever zooms IN from "the whole network fits". */
  var VIEW_M = 280;               /* metres across the SHORT side of the pane:
                                     both junction rows and both junction
                                     columns stay in frame, with room for a
                                     queue on every approach */

  Renderer.prototype.fit = function () {
    var b = this.contentBox() || this.geo.bounds || [-250, -250, 500, 500];
    var gw = Math.max(1, b[2] - b[0]);
    var gh = Math.max(1, b[3] - b[1]);
    /* One scale for both axes - stretching a street grid reads as
       distortion. A square map in a wide pane would leave big letterbox
       margins, so the viewport is cropped to the canvas aspect instead and
       the roads simply run off the edge of the frame. */
    var vw = gw, vh = gw * (this.h / this.w);
    if (vh > gh) { vh = gh; vw = gh * (this.w / this.h); }
    this.scale = Math.min(this.w / vw, this.h / vh);
    this.scaleX = this.scaleY = this.scale;
    this.cx = (b[0] + b[2]) / 2;
    this.cy = (b[1] + b[3]) / 2;

    var want = Math.min(this.w, this.h) / VIEW_M;
    if (want > this.scale) this.scale = this.scaleX = this.scaleY = want;
  };

  /* World (x east, y NORTH, as SUMO writes it) -> canvas (y DOWN). The y
     axis is flipped here and nowhere else: without it the whole map hangs
     upside down and every northbound car is drawn driving backwards. */
  Renderer.prototype.p = function (x, y) {
    return [
      this.w / 2 + (x - this.cx) * this.scaleX,
      this.h / 2 + (this.cy - y) * this.scaleY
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

  /* One corridor per STREET, not one per SUMO directional edge. The network
     file carries an edge per direction, each shaped down one of its lanes;
     drawing both put two identical bands and two sets of lane paint on the
     same street, which is what doubled the centreline and staggered the
     dashes. Opposite edges snap to the same road centre, so keying on the
     snapped ends collapses each pair into a single corridor. */
  Renderer.prototype.corridors = function () {
    var self = this;
    if (this._cor && this._corScale === this.scale && this._corW === this.w) return this._cor;

    var edges = this.geo.edges || {};
    var seen = {}, out = [];

    Object.keys(edges).forEach(function (id) {
      var sh = (edges[id].shape || []);
      if (sh.length < 2) return;
      /* the roadbed runs down the ROAD centre, not down the lane centre the
         network file stores, so opposite directions land on one line */
      var wpts = self.roadCentre(sh);
      var a = wpts[0], b = wpts[wpts.length - 1];
      var key = [Math.round(a[0] * 10) + "," + Math.round(a[1] * 10),
                 Math.round(b[0] * 10) + "," + Math.round(b[1] * 10)].sort().join("|");
      if (seen[key]) return;
      seen[key] = 1;
      out.push(wpts);
    });

    /* how far a junction's asphalt must reach: out to where the approaches
       actually stop (the net's junction box, 10.4 m on this grid) */
    var j = this.geo.junctions || {};
    var padLen = {};
    Object.keys(j).forEach(function (id) {
      var best = Infinity;
      Object.keys(edges).forEach(function (e) {
        var sh = edges[e].shape || [];
        if (sh.length < 2) return;
        var cs = self.roadCentre(sh);
        [cs[0], cs[cs.length - 1]].forEach(function (c0) {
          var d = Math.hypot(c0[0] - j[id][0], c0[1] - j[id][1]);
          if (d < best) best = d;
        });
      });
      padLen[id] = (isFinite(best) ? best : ROAD_M / 2 + 4) + 0.8;
    });

    this._cor = out.map(function (pt) {
      return pt.map(function (q) { var s2 = self.p(q[0], q[1]); return [s2[0], s2[1]]; });
    });
    this._corScale = this.scale;
    this._corW = this.w;
    this._padLen = padLen;
    return out;
  };

  /* One junction as a plus: the crossing plus one short arm per approach,
     each arm exactly as wide as the road it serves and reaching 0.8 m past
     the point where that road's asphalt stops. The shape therefore meets
     every approach edge-on, with no step and no seam, and its outline is
     the same pavement edge the road corridors draw. */
  Renderer.prototype.plusPath = function (id, q) {
    var hw = (RW / 2) * this.scale;
    var len = (id && this._padLen && this._padLen[id] ? this._padLen[id] : ROAD_M / 2 + 4) * this.scale;
    var ctx = this.ctx, x = q[0], y = q[1];
    ctx.beginPath();
    ctx.moveTo(x - len, y - hw);
    ctx.lineTo(x - hw, y - hw);
    ctx.lineTo(x - hw, y - len);
    ctx.lineTo(x + hw, y - len);
    ctx.lineTo(x + hw, y - hw);
    ctx.lineTo(x + len, y - hw);
    ctx.lineTo(x + len, y + hw);
    ctx.lineTo(x + hw, y + hw);
    ctx.lineTo(x + hw, y + len);
    ctx.lineTo(x - hw, y + len);
    ctx.lineTo(x - hw, y + hw);
    ctx.lineTo(x - len, y + hw);
    ctx.closePath();
  };

  /* Pass 1 - the curb. Every corridor and every junction throat is drawn
     once, a little wider, in the border colour. Nothing is filled here, so
     the asphalt pass can lay one continuous surface on top of it. */
  Renderer.prototype.roads = function () {
    var ctx = this.ctx, self = this, c = palette();
    var cor = this.corridors();
    var j = this.geo.junctions || {};
    var roadPx = RW * this.scale;

    function trace(pt) {
      ctx.beginPath();
      ctx.moveTo(pt[0][0], pt[0][1]);
      for (var i = 1; i < pt.length; i++) ctx.lineTo(pt[i][0], pt[i][1]);
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
    }

    function plus(id, q) {
      self.plusPath(id, q);
    }

    if (!c.dark) {
      ctx.save();
      ctx.translate(0, 1.5);
      ctx.strokeStyle = "rgba(15, 23, 42, .055)";
      ctx.lineWidth = roadPx + 6;
      cor.forEach(function (pt) { trace(pt); ctx.stroke(); });
      ctx.restore();
    }

    ctx.strokeStyle = c.edge;
    ctx.lineWidth = roadPx + 3;
    cor.forEach(function (pt) { trace(pt); ctx.stroke(); });

    var ids = Object.keys(j);
    ctx.strokeStyle = c.edge;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ids.forEach(function (id) {
      plus(id, self.p(j[id][0], j[id][1]));
      ctx.stroke();
    });
  };

  /* Pass 2 - continuous asphalt. The corridors and the junction throats are
     filled in exactly the road colour with NO stroke, so every approach
     runs into the crossing as one surface and the only lines left are the
     curbs outside it. */
  Renderer.prototype.pads = function () {
    var ctx = this.ctx, self = this, c = palette();
    var cor = this.corridors();
    var j = this.geo.junctions || {};
    var roadPx = RW * this.scale;

    ctx.strokeStyle = c.road;
    ctx.lineWidth = roadPx;
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    cor.forEach(function (pt) {
      ctx.beginPath();
      ctx.moveTo(pt[0][0], pt[0][1]);
      for (var i = 1; i < pt.length; i++) ctx.lineTo(pt[i][0], pt[i][1]);
      ctx.stroke();
    });

    ctx.fillStyle = c.road;
    Object.keys(j).forEach(function (id) {
      self.plusPath(id, self.p(j[id][0], j[id][1]));
      ctx.fill();
    });
  };

  /* Pass 3 - the paint. One solid line down the centre of each corridor
     splits the two directions; one dashed line each side splits each
     direction into its two lanes. Every mark stops short of the stop bar,
     so no paint ever reaches the junction throat. */
  Renderer.prototype.markings = function () {
    var ctx = this.ctx, c = palette();
    var cor = this.corridors();

    /* the network's junction box ends 10.4 m from its centre and the stop
       bar sits 0.6 m outside it; every mark ends on that bar, so no paint
       ever reaches the junction throat */
    var stopPx = (ROAD_M / 2 + 4.6) * this.scale;
    var edgePx = LANE_EDGE * WIDEN * this.scale;

    function clipped(a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var len = Math.hypot(dx, dy);
      if (len < stopPx * 2 + 2) return null;
      var ux = dx / len, uy = dy / len;
      return [
        [a[0] + ux * stopPx, a[1] + uy * stopPx],
        [b[0] - ux * stopPx, b[1] - uy * stopPx],
        [-uy, ux]
      ];
    }

    function lineOn(seg, off, dash) {
      ctx.save();
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(seg[0][0] + seg[2][0] * off, seg[0][1] + seg[2][1] * off);
      ctx.lineTo(seg[1][0] + seg[2][0] * off, seg[1][1] + seg[2][1] * off);
      ctx.stroke();
      ctx.restore();
    }

    ctx.lineCap = "butt";
    cor.forEach(function (pt) {
      for (var i = 1; i < pt.length; i++) {
        var seg = clipped(pt[i - 1], pt[i]);
        if (!seg) continue;
        /* centre line: solid, the one paint that never breaks */
        ctx.strokeStyle = c.dark ? "#94A3B8" : "#8C9AAB";
        ctx.globalAlpha = c.dark ? 0.8 : 0.85;
        ctx.lineWidth = 1.6;
        lineOn(seg, 0, null);
        /* lane dividers: dashed, one per direction. Painted in a slate
           rather than the theme's own lane grey, because that grey was the
           same tone as the road bed and vanished on the light theme. */
        ctx.strokeStyle = c.dark ? "#7E8CA0" : "#9AA8B8";
        ctx.globalAlpha = c.dark ? 0.85 : 0.9;
        ctx.lineWidth = 1;
        lineOn(seg, -edgePx, [7, 8]);
        lineOn(seg, edgePx, [7, 8]);
      }
    });
    ctx.globalAlpha = 1;
  };

  /* A stop bar on every approach, drawn where the network's own junction
     box ends - which is exactly where the recorded queue halts. Each bar
     covers only the two lanes coming towards the junction (from the centre
     line out to the curb), so the oncoming direction is left alone.
     Derived from the edge geometry, never from a hard-coded map. */
  Renderer.prototype.stopBars = function () {
    var ctx = this.ctx, self = this, c = palette();
    var edges = this.geo.edges || {};
    var j = this.geo.junctions || {};

    function nearestJunction(x, y) {
      var best = null, bd = Infinity;
      for (var k in j) {
        if (!Object.prototype.hasOwnProperty.call(j, k)) continue;
        var d = Math.hypot(x - j[k][0], y - j[k][1]);
        if (d < bd) { bd = d; best = j[k]; }
      }
      return bd < ROAD_M * 2 ? best : null;
    }

    Object.keys(edges).forEach(function (id) {
      var sh = edges[id].shape || [];
      if (sh.length < 2) return;
      [0, sh.length - 1].forEach(function (idx) {
        var pt = sh[idx];
        var other = idx === 0 ? sh[1] : sh[sh.length - 2];
        if (!nearestJunction(pt[0], pt[1])) return;
        /* run the bar off the ROAD centre, not off the lane centre the
           network file stores */
        var c0 = self.centreOf(pt[0], pt[1]);
        var vx = other[0] - pt[0], vy = other[1] - pt[1];
        var vl = Math.hypot(vx, vy) || 1;
        var ux = vx / vl, uy = vy / vl;      /* points away from the junction */
        /* a touch beyond the box, so a nose never sits on the paint */
        var bx = c0[0] + ux * 0.6, by = c0[1] + uy * 0.6;
        var wb = self.wx(bx, by);
        var b = self.p(wb[0], wb[1]);
        /* the traffic this bar holds drives towards the junction, so its
           two lanes are on the right of (u) - which, with the screen's y
           the other way round from the world's, is (u.y, u.x) */
        var px = -uy, py = -ux;
        var half = (BAR_HALF * WIDEN) * self.scale;
        /* from the centre line out, stopping just short of the curb paint */
        ctx.beginPath();
        ctx.moveTo(b[0] + px * 0.6, b[1] + py * 0.6);
        ctx.lineTo(b[0] + px * (half - 1.4), b[1] + py * (half - 1.4));
        ctx.lineCap = "butt";
        /* On dark asphalt the bar is white. On the light theme the road is
           white too, so the same bar turns dark ink - either way it is the
           paint that reads against the road. */
        /* white paint either way, with a thin ink rim so the bar still
           reads where the asphalt is white */
        ctx.strokeStyle = alpha(c.ink, c.dark ? 0.45 : 0.5);
        ctx.lineWidth = 5.0;
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 3.2;
        ctx.stroke();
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
      /* the chip sits left of the junction, like the old dashboard: a
         corner-anchored offset so zooming never walks it onto the box */
      var x0 = q[0] - (RW / 2) * self.scale - W - 6, y0 = q[1] - H - 5;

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

    /* One swath per rank of the queue, not one per car: drawing a swath
       behind EVERY stopped car turned a standing queue into stacked orange
       stripes. A car earns a swath only when nothing else is stopped in the
       few metres behind it, i.e. when it is the back of its own gap. */
    var queued = stopped.filter(function (v) {
      var held = false;
      for (var j = 0; j < stopped.length && !held; j++) {
        var w = stopped[j];
        var dx = w[2] - v[2], dy = w[3] - v[3];
        var d2 = dx * dx + dy * dy;
        if (d2 < 0.01 || d2 > (MIN_GAP_M * 0.55) * (MIN_GAP_M * 0.55)) continue;
        var th = v[4] * Math.PI / 180;
        var fx = Math.sin(th), fy = Math.cos(th);
        var back = -(fx * dx + fy * dy);
        var side = Math.abs(-fy * dx + fx * dy);
        if (back > 0 && side < CAR_W * 0.6) held = true;
      }
      return !held;
    });

    queued.forEach(function (v) {
      var q = self.point(v);
      var rad = (v[4] - 90) * Math.PI / 180;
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
    if (this.opts.spillback === false) return;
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

    /* A car that stands level with a neighbour in the same road, within half
       a car length, is drawn as a plain tile with no corner rounding or
       outline. Rounded, outlined tiles side by side read as one strip; tiles
       only ever shared that edge when the two cars really do overlap in the
       recorded data (the grid packs traffic to ~3 m there), so this hides a
       sampling artefact without inventing or moving anything. */
    var packed = {};
    for (var p1 = 0; p1 < veh.length; p1++) {
      var va = veh[p1];
      for (var p2 = p1 + 1; p2 < veh.length; p2++) {
        var vb = veh[p2];
        var ddx = vb[2] - va[2], ddy = vb[3] - va[3];
        var d2 = ddx * ddx + ddy * ddy;
        if (d2 > (CAR_L * 0.65) * (CAR_L * 0.65)) continue;
        var ra = (va[4] - 90) * Math.PI / 180;
        var along = Math.abs(Math.cos(ra) * ddx + Math.sin(ra) * ddy);
        var across = Math.abs(-Math.sin(ra) * ddx + Math.cos(ra) * ddy);
        if (along < CAR_L * 0.95 && across < CAR_W * 0.85) {
          packed[va[0]] = 1; packed[vb[0]] = 1;
        }
      }
    }

    for (var i = 0; i < veh.length; i++) {
      var v = veh[i];
      var type = v[1], x = v[2], y = v[3], deg = v[4], sp = v[5];
      var brake = false;

      /* the sim reports heading clockwise from NORTH: 0 north, 90 east.
         Canvas zero is +x, i.e. east, so every heading is shifted by a
         quarter turn. Without this a car on an east-west street was drawn
         across its own lane - the "rectangle the wrong way" look. */
      var halfM = (CAR_L * (type === 1 ? 1.3 : 1)) / 2;
      var ang = (deg - 90) * Math.PI / 180;   /* the canvas angle: y is DOWN
                                                 on screen, so a heading of
                                                 0 (north) is -90 deg here */
      /* The recorded point is the NOSE, so the body's own centre sits half a
         length back from it, along the car's WORLD direction. The centre is
         the point that travels: moving the nose and then stepping back along
         the (turning) heading makes a car pivot on its nose through a
         junction and skid its tail out of the lane. */
      var thM = deg * Math.PI / 180;
      var cxM = x - Math.sin(thM) * halfM;
      var cyM = y - Math.cos(thM) * halfM;

      if (nxt && nxt[v[0]]) {
        var nx = nxt[v[0]];
        /* A car that is standing still in both frames gets no interpolation
           at all, so it cannot shimmer between samples. */
        if (sp > 0.15 || nx[5] > 0.15) {
          var thB = nx[4] * Math.PI / 180;
          var bxM = nx[2] - Math.sin(thB) * halfM;
          var byM = nx[3] - Math.cos(thB) * halfM;
          var swing = Math.abs(((nx[4] - deg + 540) % 360) - 180);
          var moved = Math.hypot(bxM - cxM, byM - cyM);
          var corner = null;
          if (swing > 18 && moved > 0.4) {
            /* Samples are a second apart, so a junction turn usually happens
               between two of them. Walking the centre along the straight
               chord would cut the corner, so it is walked round the turn
               instead: a quadratic curve pulled towards the point where the
               old and new heading lines meet - the corner of the turn. */
            var lx = Math.sin(thM), ly = Math.cos(thM);
            var mx = Math.sin(thB), my = Math.cos(thB);
            var den = lx * my - ly * mx;
            if (Math.abs(den) > 0.08) {
              var s = ((bxM - cxM) * my - (byM - cyM) * mx) / den;
              /* the corner must lie AHEAD of the car and BEHIND its next
                 sample: a "corner" behind the car would bend the path
                 backwards and spin the body the wrong way */
              if (s > 0.2 && s < moved * 3 && moved - s > 0.2 && moved - s < moved * 3) {
                corner = [cxM + lx * s, cyM + ly * s];
              }
            }
          }
          if (corner) {
            var ia = 1 - a;
            var ox = cxM, oy = cyM;
            cxM = ia * ia * ox + 2 * ia * a * corner[0] + a * a * bxM;
            cyM = ia * ia * oy + 2 * ia * a * corner[1] + a * a * byM;
          } else {
            cxM += (bxM - cxM) * a;
            cyM += (byM - cyM) * a;
          }
          /* the body always turns the SHORT way round - never through the
             180 deg the other way, which reads as a car spinning backwards */
          ang = (angLerp(deg, nx[4], a) - 90) * Math.PI / 180;
        }
      }
      var wpt = self.wx(cxM, cyM);
      var q = self.p(wpt[0], wpt[1]);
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
      var flat = !!packed[v[0]];
      ctx.fillStyle = col;
      ctx.globalAlpha = sp < 0.6 ? 0.9 : 1;
      ctx.beginPath();
      if (flat) ctx.rect(-L, -Wd, L * 2, Wd * 2);
      else ctx.roundRect(-L, -Wd, L * 2, Wd * 2, Wd * 0.4);
      ctx.fill();
      /* a hairline border keeps a car readable against a white road and
         against the car in front of it; an overlapping pair drops it */
      ctx.shadowColor = "transparent";
      if (!flat) {
        ctx.strokeStyle = alpha(c.dark ? "#0B1220" : "#0F172A", c.dark ? 0.5 : 0.3);
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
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
        var ox = (-dyr / dl) * LANE_M * WIDEN * self.scale;
        var oy = (dxr / dl) * LANE_M * WIDEN * self.scale;
        var ax = q[0] + ox, ay = q[1] + oy, bx = q2[0] + ox, by = q2[1] + oy;

        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = alpha(c.evp, 0.16);
        ctx.lineWidth = (RW / 2 - 3) * self.scale;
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
    this.pads();
    this.markings();
    this.stopBars();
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
