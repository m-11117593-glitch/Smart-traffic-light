window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};
  var KPI_LIST = [
    { id: "avg_wait_s", dec: 1 },
    { id: "person_wait_s", dec: 1 },
    { id: "p95_wait_s", dec: 1 },
    { id: "worst_approach_avg_wait_s", dec: 1 },
    { id: "amb_timeloss_mean_s", dec: 1 },
    { id: "co2_g_per_veh_km", dec: 0 }
  ];

  /* decorative, aria-hidden wave: texture, not a data series */
  var AMBIENT = '<svg class="ambient" aria-hidden="true" viewBox="0 0 200 26" preserveAspectRatio="none"><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17"/><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17" transform="translate(200 0)"/></svg>';

  function kpiCard(k) {
    var rec = M.F.record("A6_ppo_evp", k.id);
    var base = M.F.record("A0_fixed", k.id);
    var d = M.F.delta("A6_ppo_evp", k.id);
    var unit = rec ? rec.unit : M.F.unit(k.id);
    var valHTML = rec && rec.value !== null
      ? "<span class=\"kpi-val\">" + M.F.num(rec.value, k.dec) + "</span><span class=\"kpi-unit\">" + unit + "</span>"
      : "<span class=\"kpi-val missing\">&#8212;</span><span class=\"tag\">awaiting M1</span>";
    return "<article class=\"kpi\">" +
      "<div class=\"kpi-label\">" + M.F.label(k.id) + "</div>" +
      "<div class=\"kpi-row\">" + valHTML + M.F.deltaHTML(d) + "</div>" +
      "<div class=\"kpi-base\">A0 " + (base && base.value !== null ? M.F.num(base.value, k.dec) : "\u2014") + " " + unit + "</div>" +
      AMBIENT +
    "</article>";
  }

  M.views.algorithm = {
    mount: function (root) {
      var scen = M.F.scenarioLabel(M.F.state.scenario);
      root.innerHTML =
        "<div class=\"section-head\" style=\"margin-top:0\">" +
          "<h2>Fixed-time vs PPO + EVP</h2>" +
          "<span class=\"hint\" data-role=\"hint\">same route, same demand, paired seeds - " + scen + "</span>" +
        "</div>" +
        "<div class=\"product-card\">" +
          "<div class=\"card-head\">" +
            "<div class=\"card-title\">Side-by-side replay</div>" +
            "<div class=\"card-sub\">hover a vehicle for its speed and state</div>" +
          "</div>" +
          "<div data-role=\"player\"></div>" +
        "</div>" +

        "<div class=\"section-head\" style=\"margin-top:22px\">" +
          "<h2 style=\"font-size:14px\">Key metrics</h2>" +
          "<span class=\"hint\">A6 against the A0 baseline, same scenario</span>" +
        "</div>" +
        "<div class=\"kpi-grid\" data-role=\"kpis\">" + KPI_LIST.map(kpiCard).join("") + "</div>" +

        "<div class=\"section-head\" style=\"margin-top:22px\">" +
          "<h2 style=\"font-size:14px\">Ablation: average wait by arm</h2>" +
          "<span class=\"hint\">whiskers are 95% CI across seeds</span>" +
        "</div>" +
        "<div class=\"chart\" data-role=\"chart\"></div>";

      var host = root.querySelector("[data-role=player]");
      if (M.SplitReplay) {
        this.player = new M.SplitReplay(host, { arms: ["A0_fixed", "A6_ppo_evp"] });
      } else {
        host.innerHTML = "<div class=\"empty\">Replay player not loaded.</div>";
      }
      this.chartHost = root.querySelector("[data-role=chart]");
      M.chart.ablation(this.chartHost, "avg_wait_s");
      M.reveal(root.querySelectorAll(".kpi"), { stagger: .05 });
    },

    refresh: function (root) {
      var host = root && root.querySelector ? root : document.getElementById("view");
      var kp = host.querySelector("[data-role=kpis]");
      if (kp) kp.innerHTML = KPI_LIST.map(kpiCard).join("");
      var ch = host.querySelector("[data-role=chart]");
      if (ch) M.chart.ablation(ch, "avg_wait_s");
      var hint = host.querySelector("[data-role=hint]");
      if (hint) hint.textContent = "same route, same demand, paired seeds - " + M.F.scenarioLabel(M.F.state.scenario);
      M.reveal(host.querySelectorAll(".kpi"), { stagger: .04 });
    },

    unmount: function () {
      if (this.player) { this.player.destroy(); this.player = null; }
    }
  };
})(window.M3);
