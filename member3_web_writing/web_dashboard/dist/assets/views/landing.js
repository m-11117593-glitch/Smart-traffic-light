window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};

  /* decorative, aria-hidden wave: texture, not a data series */
  var AMBIENT = '<svg class="ambient" aria-hidden="true" viewBox="0 0 200 26" preserveAspectRatio="none"><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17"/><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17" transform="translate(200 0)"/></svg>';

  function statCard(o) {
    return "<article class=\"stat\">" +
      "<div class=\"stat-label\">" + o.label + "</div>" +
      "<div class=\"stat-value\"><span data-count=\"" + o.id + "\">&#8212;</span>" +
        (o.unit ? "<span class=\"unit\">" + o.unit + "</span>" : "") + "</div>" +
      "<div class=\"stat-foot\">" + o.foot + "</div>" +
      AMBIENT +
    "</article>";
  }

  var STEPS = [
    "Sense - lane counts, queue length and ambulance position come from the detectors a city already has.",
    "Shield - every proposed phase is checked against yellow timings, min and max green and the EVP window before it is allowed out.",
    "Signal - the cabinet executes the checked phase and writes an audit entry. If the check fails, the fallback controller runs."
  ];

  /* Three stages, built as real buttons so click, Enter and Space all work
     the same way and the browser keeps focus handling sane. */
  var VIZ = [
    '<div class="pipe-viz viz-sense" aria-hidden="true"><svg viewBox="0 0 46 46">' +
      '<circle class="arc" cx="23" cy="23" r="7"/>' +
      '<circle class="arc" cx="23" cy="23" r="13" opacity=".7"/>' +
      '<circle class="arc" cx="23" cy="23" r="19" opacity=".45"/>' +
      '<circle class="ping" cx="23" cy="23" r="19" fill="none" stroke="currentColor" stroke-width="1"/>' +
      '<g class="sweep"><path d="M23 23 L23 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".9"/></g>' +
      '<circle cx="23" cy="23" r="2" fill="currentColor"/></svg></div>',
    '<div class="pipe-viz viz-shield" aria-hidden="true"><svg viewBox="0 0 46 46">' +
      '<path class="shell" d="M23 6 L37 12 V23 C37 31 30 37 23 40 C16 37 9 31 9 23 V12 Z"/>' +
      '<circle class="ring" cx="23" cy="23" r="10"/>' +
      '<g class="breathe"><path d="M17 23 l4 4 l8 -9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>' +
    '</svg></div>',
    '<div class="pipe-viz viz-signal" aria-hidden="true"><svg viewBox="0 0 46 46">' +
      '<circle class="ripple" cx="23" cy="23" r="18"/>' +
      '<line class="arm" x1="6" y1="23" x2="16" y2="23"/><line class="arm" x1="30" y1="23" x2="40" y2="23"/>' +
      '<line class="arm" x1="23" y1="6" x2="23" y2="16"/><line class="arm" x1="23" y1="30" x2="23" y2="40"/>' +
      '<rect x="19" y="19" width="8" height="8" rx="2" fill="currentColor" opacity=".85"/>' +
      '<circle class="node" cx="23" cy="6" r="1.7"/><circle class="node" cx="23" cy="40" r="1.7"/>' +
      '<circle class="node" cx="6" cy="23" r="1.7"/><circle class="node" cx="40" cy="23" r="1.7"/>' +
    '</svg></div>'
  ];

  function pipelineHTML() {
    var nodes = [
      { n: 1, t: "Sense", s: "lane counts, queues" },
      { n: 2, t: "Shield", s: "yellow, green, EVP" },
      { n: 3, t: "Signal", s: "phase out, audit" }
    ];
    var parts = ["<div class=\"pipeline\"><ol class=\"pipe-track\" data-role=\"pipe-track\">"];
    nodes.forEach(function (n, i) {
      parts.push(
        "<li class=\"pipe-cell\"><div class=\"pipeline-step\" role=\"button\" tabindex=\"0\" data-step=\"" + i +
        "\" aria-pressed=\"false\" aria-label=\"Stage " + n.n + ": " + n.t + "\">" +
          "<span class=\"pipe-head\"><span class=\"pipe-num\">" + n.n + "</span>" +
          "<span class=\"pipe-title\">" + n.t + "</span></span>" +
          "<span class=\"pipe-sub\">" + n.s + "</span>" + VIZ[i] +
        "</div></li>"
      );
      if (i < nodes.length - 1) parts.push("<li class=\"pipe-arrow\" aria-hidden=\"true\"></li>");
    });
    parts.push("</ol><p class=\"pipe-detail\" data-role=\"pipe-detail\" aria-live=\"polite\"></p></div>");
    return parts.join("");
  }

  M.views.landing = {
    mount: function (root) {
      if (this._stop) { this._stop(); this._stop = null; }
      var scen = M.F.scenarioLabel(M.F.state.scenario);
      /* headline = GreenWave v2, every percentage is against A0 fixed-time */
      var COMPARE = "GreenWave_v2";
      var BASE = "A0_fixed";
      var dWait = M.F.delta(COMPARE, "avg_wait_s");
      var dAmb = M.F.delta(COMPARE, "amb_timeloss_mean_s");
      var dP95 = M.F.delta(COMPARE, "p95_wait_s");
      var waitRec = M.F.record(COMPARE, "avg_wait_s");
      var baseRec = M.F.record(BASE, "avg_wait_s");
      var p95Rec = M.F.record(COMPARE, "p95_wait_s");
      var p95Base = M.F.record(BASE, "p95_wait_s");
      var ambGW = M.F.record(COMPARE, "amb_timeloss_mean_s");
      var ambA0 = M.F.record(BASE, "amb_timeloss_mean_s");
      var evOK = ambGW && ambA0 && ambGW.value !== null && ambA0.value !== null;
      function vs(a, b, u) {
        return a && b && a.value !== null && b.value !== null
          ? "GreenWave v2 " + M.F.num(a.value, 1) + " " + u + " vs A0 fixed-time " + M.F.num(b.value, 1) + " " + u
          : "no data for this seed";
      }

      root.innerHTML =
        "<section class=\"hero\">" +
          "<canvas class=\"hero-canvas\" data-role=\"hero\"></canvas>" +
          "<div class=\"hero-inner\">" +
            "<div class=\"kicker\">WFEO 2027 - Challenge 3</div>" +
            "<h1>A retrofit signal controller that a city can <em>actually afford</em>.</h1>" +
            "<p>Smart traffic light sits on the traffic lights a city already owns. It adds adaptive timing, verified-safe ambulance priority, and a graceful fallback when sensors fail - without new roads, new poles, or a working internet connection.</p>" +
            "<div class=\"hero-cta\">" +
              "<a class=\"btn btn-primary\" href=\"#algorithm\">Open the comparison</a>" +
              "<a class=\"btn\" href=\"#method\" data-role=\"to-method\">How it works</a>" +
            "</div>" +
          "</div>" +
        "</section>" +

        "<section class=\"section\">" +
          "<div class=\"section-head\"><h2>Headline result</h2><span class=\"hint\">" + scen + " - GreenWave v2 vs A0 fixed-time, same route and seed</span></div>" +
          "<div class=\"stats\">" +
            statCard({ id: "s1", label: "Avg wait change", unit: "%",
              foot: vs(waitRec, baseRec, "s") }) +
            statCard({ id: "s2", label: "Ambulance time saved", unit: "%",
              foot: evOK ? vs(ambGW, ambA0, "s") : "no emergency vehicle in this seed" }) +
            statCard({ id: "s3", label: "p95 wait change", unit: "%",
              foot: vs(p95Rec, p95Base, "s") }) +
          "</div>" +
        "</section>" +

        "<section class=\"section\" id=\"method\">" +
          "<div class=\"section-head\"><h2>The pipeline</h2><span class=\"hint\">one decision every 5 s per junction</span></div>" +
            pipelineHTML() +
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

      /* pipeline: click or Enter/Space pins a stage, rewrites the caption and
         sweeps a highlight down the connectors */
      var cards = root.querySelectorAll(".pipeline-step");
      var track = root.querySelector("[data-role=pipe-track]");
      var detail = root.querySelector("[data-role=pipe-detail]");
      var pulseTimer = 0;

      function pick(i, pulse) {
        Array.prototype.forEach.call(cards, function (n, k) {
          var on = k === i;
          n.classList.toggle("is-active", on);
          n.setAttribute("aria-pressed", on ? "true" : "false");
        });
        if (detail) detail.textContent = STEPS[i] || "";
        if (!pulse || !track) return;
        track.classList.remove("is-pulsing");
        void track.offsetWidth;
        track.classList.add("is-pulsing");
        window.clearTimeout(pulseTimer);
        pulseTimer = window.setTimeout(function () { track.classList.remove("is-pulsing"); }, 900);
      }

      Array.prototype.forEach.call(cards, function (n, i) {
        n.addEventListener("click", function () { pick(i, true); });
        n.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
            e.preventDefault();
            pick(i, true);
          }
        });
      });
      pick(0, false);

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
