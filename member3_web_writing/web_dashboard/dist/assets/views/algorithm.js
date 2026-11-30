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
          "<h2>Arm vs arm comparison</h2>" +
          "<span class=\"hint\" data-role=\"hint\">same route, same demand, paired seeds - " + scen + "</span>" +
        "</div>" +
        "<div class=\"product-card\">" +
          "<div class=\"card-head\">" +
            "<div class=\"card-title\">Side-by-side replay</div>" +
            "<div class=\"cmp\" data-role=\"cmp\">" +
              "<select data-role=\"arm-a\" aria-label=\"Left side arm\"></select>" +
              "<span class=\"cmp-vs\">vs</span>" +
              "<select data-role=\"arm-b\" aria-label=\"Right side arm\"></select>" +
            "</div>" +
          "</div>" +
          "<div class=\"card-sub cmp-note\">pick any two arms - hover a vehicle for its speed and state. " +
            "Every junction runs one approach at a time - north, east, south, west - and each car picks straight, right or left with equal odds, so any car can leave on any arm. A left turn is protected and never meets oncoming traffic. The signal head on the map is four spokes; the lit spoke (with a dot) is the approach that holds the green, and the number beside it is the seconds until the light changes.</div>" +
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

      this.playerHost = root.querySelector("[data-role=player]");
      this.renderCompare(root);
      this.mountPlayer();
      this.chartHost = root.querySelector("[data-role=chart]");
      M.chart.ablation(this.chartHost, "avg_wait_s");
      M.reveal(root.querySelectorAll(".kpi"), { stagger: .05 });
    },


    /* the two compared arms; any arm the replay data covers can be picked */
    pick: { a: "A0_fixed", b: "A6_ppo_evp" },

    optionsFor: function (arms, sel) {
      var html = "";
      for (var i = 0; i < arms.length; i++) {
        var id = arms[i].id;
        var has = !!(M.REPLAY_FILES && M.REPLAY_FILES.arms && M.REPLAY_FILES.arms[id]);
        html += "<option value=\"" + id + "\"" + (id === sel ? " selected" : "") +
          ">" + id + " - " + arms[i].label + (has ? "" : " (no replay yet)") + "</option>";
      }
      return html;
    },

    renderCompare: function (root) {
      var self = this;
      var arms = M.F.arms();
      var aSel = root.querySelector("[data-role=arm-a]");
      var bSel = root.querySelector("[data-role=arm-b]");
      if (!aSel || !bSel) return;
      aSel.innerHTML = this.optionsFor(arms, this.pick.a);
      bSel.innerHTML = this.optionsFor(arms, this.pick.b);
      aSel.value = this.pick.a;
      bSel.value = this.pick.b;
      aSel.addEventListener("change", function () {
        /* picking the arm already on the right swaps the two sides instead */
        if (aSel.value === self.pick.b) self.pick.b = self.pick.a;
        self.pick.a = aSel.value;
        self.applyPick(root);
      });
      bSel.addEventListener("change", function () {
        if (bSel.value === self.pick.a) self.pick.a = self.pick.b;
        self.pick.b = bSel.value;
        self.applyPick(root);
      });
    },

    applyPick: function (root) {
      var aSel = root.querySelector("[data-role=arm-a]");
      var bSel = root.querySelector("[data-role=arm-b]");
      if (aSel) aSel.value = this.pick.a;
      if (bSel) bSel.value = this.pick.b;
      this.mountPlayer();
    },

    mountPlayer: function () {
      var host = this.playerHost;
      if (!host) return;
      if (this.player) { this.player.destroy(); this.player = null; }
      host.innerHTML = "";
      if (!M.SplitReplay) {
        host.innerHTML = "<div class=\"empty\">Replay player not loaded.</div>";
        return;
      }
      this.player = new M.SplitReplay(host, { arms: [this.pick.a, this.pick.b] });
      if (M.motion) M.motion.upgrade(host);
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
