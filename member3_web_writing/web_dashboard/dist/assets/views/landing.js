window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};

  function statCard(o) {
    var tint = o.tint || "#00E5FF";
    return "<article class=\"stat\" style=\"--accent:" + tint + "\">" +
      "<div class=\"stat-label\">" + o.label + "</div>" +
      "<div class=\"stat-value\"><span data-count=\"" + o.id + "\">&#8212;</span>" +
        (o.unit ? "<span class=\"unit\">" + o.unit + "</span>" : "") + "</div>" +
      "<div class=\"stat-foot\">" + o.foot + "</div>" +
    "</article>";
  }

  function pipelineSVG() {
    var nodes = [
      { x: 8, t: "Sense", s: "lane counts - queue - ambulance" },
      { x: 262, t: "Shield", s: "yellow - min/max green - EVP" },
      { x: 516, t: "Signal", s: "phase out - audit log" }
    ];
    var parts = [];
    parts.push("<svg viewBox=\"0 0 700 158\" role=\"img\" aria-label=\"Sense to Shield to Signal pipeline\">");
    parts.push("<path class=\"pipe-link\" d=\"M162 62 H258\"/>");
    parts.push("<path class=\"pipe-flow\" d=\"M162 62 H258\"/>");
    parts.push("<path class=\"pipe-link\" d=\"M416 62 H512\"/>");
    parts.push("<path class=\"pipe-flow\" d=\"M416 62 H512\" style=\"animation-delay:.5s\"/>");
    nodes.forEach(function (n) {
      parts.push("<g class=\"pipe-node\">");
      parts.push("<rect x=\"" + n.x + "\" y=\"26\" width=\"154\" height=\"74\" rx=\"10\"/>");
      parts.push("<text x=\"" + (n.x + 16) + "\" y=\"56\">" + n.t + "</text>");
      parts.push("<text class=\"sub\" x=\"" + (n.x + 16) + "\" y=\"76\">" + n.s + "</text>");
      parts.push("</g>");
    });
    parts.push("<text class=\"sub\" x=\"8\" y=\"134\" fill=\"#5C6F8C\" style=\"font-size:11px\">Every tick: the policy proposes a phase, the shield checks it, the junction executes it. The shield never lets an unsafe phase through.</text>");
    parts.push("</svg>");
    return parts.join("");
  }

  /* Lightweight iso city backdrop. Cheap on purpose: no WebGL, no library. */
  function startHero(canvas) {
    var ctx = canvas.getContext("2d");
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0, h = 0, cx = 0, cy = 0;
    var mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    var pulses = [];
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var raf = null;
    var t0 = performance.now();

    function fit() {
      w = canvas.clientWidth || 600;
      h = canvas.clientHeight || 340;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = w * 0.64;
      cy = h * 0.34;
    }

    function iso(x, y) {
      return [cx + (x - y) * 30, cy + (x + y) * 14];
    }

    function seedPulses() {
      pulses = [];
      for (var i = 0; i < 9; i++) {
        pulses.push({
          lane: Math.floor(Math.random() * 9) - 4,
          dir: Math.random() < 0.5 ? 1 : -1,
          p: Math.random(),
          speed: 0.05 + Math.random() * 0.06,
          hot: Math.random() < 0.25
        });
      }
    }

    function frame(ts) {
      var t = (ts - t0) / 1000;
      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(mouse.x * 12, mouse.y * 8);

      ctx.lineWidth = 1;
      for (var i = -5; i <= 5; i++) {
        var a = iso(i, -5), b = iso(i, 5);
        var c = iso(-5, i), d = iso(5, i);
        var fade = 1 - Math.min(1, Math.abs(i) / 6);
        ctx.strokeStyle = "rgba(0,229,255," + (0.10 * fade + 0.03).toFixed(3) + ")";
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        ctx.strokeStyle = "rgba(120,160,220," + (0.07 * fade + 0.02).toFixed(3) + ")";
        ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
      }

      ctx.globalCompositeOperation = "lighter";
      pulses.forEach(function (p) {
        p.p += p.speed * (reduce ? 0 : 1);
        if (p.p > 1) { p.p = 0; p.lane = Math.floor(Math.random() * 9) - 4; }
        var along = -5 + p.p * 10;
        var pt = p.dir > 0 ? iso(p.lane, along) : iso(along, p.lane);
        var col = p.hot ? "0,229,255" : "160,190,230";
        var g = ctx.createRadialGradient(pt[0], pt[1], 0, pt[0], pt[1], 16);
        g.addColorStop(0, "rgba(" + col + "," + (p.hot ? 0.85 : 0.4) + ")");
        g.addColorStop(1, "rgba(" + col + ",0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 16, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalCompositeOperation = "source-over";
      ctx.restore();

      /* fade the grid out towards the left so the headline stays readable */
      var mask = ctx.createLinearGradient(0, 0, w, 0);
      mask.addColorStop(0, "rgba(9,13,22,1)");
      mask.addColorStop(0.55, "rgba(9,13,22,0.72)");
      mask.addColorStop(1, "rgba(9,13,22,0)");
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, w * 0.72, h);

      if (!reduce) raf = requestAnimationFrame(frame);
    }

    fit();
    seedPulses();
    if (reduce) { frame(performance.now()); } else { raf = requestAnimationFrame(frame); }

    function onMove(e) {
      var r = canvas.getBoundingClientRect();
      mouse.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      mouse.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    }
    canvas.addEventListener("pointermove", onMove);
    window.addEventListener("resize", fit);

    return function stop() {
      if (raf) cancelAnimationFrame(raf);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", fit);
    };
  }

  M.views.landing = {
    mount: function (root) {
      var scen = M.F.scenarioLabel(M.F.state.scenario);
      var dWait = M.F.delta("A6_ppo_evp", "avg_wait_s");
      var dAmb = M.F.delta("A6_ppo_evp", "amb_timeloss_mean_s");
      var dP95 = M.F.delta("A6_ppo_evp", "p95_wait_s");
      var waitRec = M.F.record("A6_ppo_evp", "avg_wait_s");
      var baseRec = M.F.record("A0_fixed", "avg_wait_s");
      var ambA6 = M.F.record("A6_ppo_evp", "amb_timeloss_mean_s");
      var ambA0 = M.F.record("A0_fixed", "amb_timeloss_mean_s");

      root.innerHTML =
        "<section class=\"hero\">" +
          "<canvas class=\"hero-canvas\" data-role=\"hero\"></canvas>" +
          "<div class=\"hero-inner\">" +
            "<div class=\"kicker\">WFEO 2027 - Challenge 3</div>" +
            "<h1>A retrofit signal controller that a city can <em>actually afford</em>.</h1>" +
            "<p>GreenWave Edge sits on the traffic lights a city already owns. It adds adaptive timing, verified-safe ambulance priority, and a graceful fallback when sensors fail - without new roads, new poles, or a working internet connection.</p>" +
            "<div class=\"hero-cta\">" +
              "<a class=\"btn btn-primary\" href=\"#algorithm\">Open the comparison</a>" +
              "<a class=\"btn\" href=\"#method\" data-role=\"to-method\">How it works</a>" +
            "</div>" +
          "</div>" +
        "</section>" +

        "<section class=\"section\">" +
          "<div class=\"section-head\"><h2>Headline result</h2><span class=\"hint\">" + scen + " - PPO + EVP vs fixed-time, paired seeds</span></div>" +
          "<div class=\"stats\">" +
            statCard({ id: "s1", label: "Avg wait change", unit: "%", tint: "#00E5FF",
              foot: (waitRec ? "A6 now " + M.F.num(waitRec.value, 1) + " s vs A0 " + M.F.num(baseRec ? baseRec.value : null, 1) + " s" : "awaiting M1") }) +
            statCard({ id: "s2", label: "Ambulance time saved", unit: "%", tint: "#8B7CFF",
              foot: (ambA6 && ambA0 ? "A6 " + M.F.num(ambA6.value, 1) + " s vs A0 " + M.F.num(ambA0.value, 1) + " s" : "awaiting M1") }) +
            statCard({ id: "s3", label: "p95 wait change", unit: "%", tint: "#FF9F1C",
              foot: "tail latency, not just the mean" }) +
          "</div>" +
        "</section>" +

        "<section class=\"section\" id=\"method\">" +
          "<div class=\"section-head\"><h2>The pipeline</h2><span class=\"hint\">one decision every 5 s per junction</span></div>" +
          "<div class=\"pipeline\">" + pipelineSVG() + "</div>" +
        "</section>" +

        "<section class=\"section grid-2\">" +
          "<div class=\"panel\"><h3>What it is</h3>" +
            "<div class=\"kv\"><span>Retrofit layer</span><span>existing cabinet</span></div>" +
            "<div class=\"kv\"><span>Safety</span><span>shield-enforced invariants</span></div>" +
            "<div class=\"kv\"><span>Fallback</span><span>PPO to MaxPressure to fixed</span></div>" +
            "<div class=\"kv\"><span>Compute</span><span>one edge box per zone</span></div>" +
            "<div class=\"kv\"><span>Fairness</span><span>audited per approach</span></div>" +
          "</div>" +
          "<div class=\"panel\"><h3>What it is not</h3>" +
            "<div class=\"kv\"><span>Field tested</span><span>no - simulated only</span></div>" +
            "<div class=\"kv\"><span>New infrastructure</span><span>no roads, no poles</span></div>" +
            "<div class=\"kv\"><span>RL always wins</span><span>reported honestly</span></div>" +
            "<div class=\"kv\"><span>Cloud dependency</span><span>none at runtime</span></div>" +
            "<div class=\"kv\"><span>Vendor lock-in</span><span>open controller interface</span></div>" +
          "</div>" +
        "</section>";

      var c = root.querySelector("[data-role=hero]");
      if (c) this._stop = startHero(c);
      var tm = root.querySelector("[data-role=to-method]");
      if (tm) tm.addEventListener("click", function (e) {
        e.preventDefault();
        var m = document.getElementById("method");
        if (m) m.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      M.countUp(root.querySelector("[data-count=s1]"), dWait ? dWait.value_pct : null, 1);
      M.countUp(root.querySelector("[data-count=s2]"), dAmb ? dAmb.value_pct : null, 1);
      M.countUp(root.querySelector("[data-count=s3]"), dP95 ? dP95.value_pct : null, 1);
      M.reveal(root.querySelectorAll(".stat"), { stagger: .08, delay: .1 });
    },

    refresh: function () { this.mount(arguments[0] || document.getElementById("view")); },

    unmount: function () {
      if (this._stop) { this._stop(); this._stop = null; }
    }
  };
})(window.M3);
