window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};

  function statCard(o) {
    return "<article class=\"stat\">" +
      "<div class=\"stat-label\">" + o.label + "</div>" +
      "<div class=\"stat-value\"><span data-count=\"" + o.id + "\">&#8212;</span>" +
        (o.unit ? "<span class=\"unit\">" + o.unit + "</span>" : "") + "</div>" +
      "<div class=\"stat-foot\">" + o.foot + "</div>" +
    "</article>";
  }

  var STEPS = [
    "Sense - lane counts, queue length and ambulance position come from the detectors a city already has.",
    "Shield - every proposed phase is checked against yellow timings, min and max green and the EVP window before it is allowed out.",
    "Signal - the cabinet executes the checked phase and writes an audit entry. If the check fails, the fallback controller runs."
  ];

  function pipelineSVG() {
    var nodes = [
      { x: 8, t: "Sense", s: "lane counts, queues" },
      { x: 262, t: "Shield", s: "yellow, green, EVP" },
      { x: 516, t: "Signal", s: "phase out, audit" }
    ];
    var parts = [];
    parts.push("<svg viewBox=\"0 0 700 118\" role=\"img\" aria-label=\"Sense to Shield to Signal pipeline\">");
    parts.push("<path class=\"pipe-link\" d=\"M162 62 H258\"/>");
    parts.push("<path class=\"pipe-flow\" d=\"M162 62 H258\"/>");
    parts.push("<path class=\"pipe-link\" d=\"M416 62 H512\"/>");
    parts.push("<path class=\"pipe-flow\" d=\"M416 62 H512\" style=\"animation-delay:.5s\"/>");
    nodes.forEach(function (n, i) {
      parts.push("<g class=\"pipe-node\" data-step=\"" + i + "\" tabindex=\"0\" role=\"button\" aria-label=\"Stage " + (i + 1) + ": " + n.t + "\">");
      parts.push("<rect x=\"" + n.x + "\" y=\"26\" width=\"154\" height=\"74\" rx=\"12\"/>");
      parts.push("<g class=\"num\" transform=\"translate(" + (n.x + 22) + ",47)\">");
      parts.push("<circle r=\"9\" cx=\"0\" cy=\"0\"/>");
      parts.push("<text x=\"0\" y=\"3.4\" text-anchor=\"middle\" style=\"font-size:9.5px;font-weight:700\">" + (i + 1) + "</text>");
      parts.push("</g>");
      parts.push("<text x=\"" + (n.x + 38) + "\" y=\"51\">" + n.t + "</text>");
      parts.push("<text class=\"sub\" x=\"" + (n.x + 16) + "\" y=\"82\">" + n.s + "</text>");
      parts.push("</g>");
    });
    parts.push("</svg>");
    return parts.join("");
  }

  M.views.landing = {
    mount: function (root) {
      if (this._stop) { this._stop(); this._stop = null; }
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
            statCard({ id: "s1", label: "Avg wait change", unit: "%",
              foot: (waitRec ? "A6 now " + M.F.num(waitRec.value, 1) + " s vs A0 " + M.F.num(baseRec ? baseRec.value : null, 1) + " s" : "awaiting M1") }) +
            statCard({ id: "s2", label: "Ambulance time saved", unit: "%",
              foot: (ambA6 && ambA0 ? "A6 " + M.F.num(ambA6.value, 1) + " s vs A0 " + M.F.num(ambA0.value, 1) + " s" : "awaiting M1") }) +
            statCard({ id: "s3", label: "p95 wait change", unit: "%",
              foot: "tail latency, not just the mean" }) +
          "</div>" +
        "</section>" +

        "<section class=\"section\" id=\"method\">" +
          "<div class=\"section-head\"><h2>The pipeline</h2><span class=\"hint\">one decision every 5 s per junction</span></div>" +
          "<div class=\"pipeline\">" + pipelineSVG() + "<div class=\"pipe-detail\" data-role=\"pipe-detail\"></div></div>" +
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
      if (c && M.heroCity) this._stop = M.heroCity(c);

      var tm = root.querySelector("[data-role=to-method]");
      if (tm) tm.addEventListener("click", function (e) {
        e.preventDefault();
        var m = document.getElementById("method");
        if (m) m.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      /* pipeline: hover is CSS, click pins a stage and explains it */
      var nodes = root.querySelectorAll(".pipe-node");
      var detail = root.querySelector("[data-role=pipe-detail]");
      function pick(i) {
        Array.prototype.forEach.call(nodes, function (n, k) {
          n.classList.toggle("is-active", k === i);
          n.setAttribute("aria-pressed", k === i ? "true" : "false");
        });
        if (detail) detail.textContent = STEPS[i] || "";
      }
      Array.prototype.forEach.call(nodes, function (n, i) {
        n.addEventListener("click", function () { pick(i); });
        n.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(i); }
        });
      });
      pick(0);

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
