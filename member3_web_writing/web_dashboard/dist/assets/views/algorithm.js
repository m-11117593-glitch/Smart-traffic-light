window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  M.views = M.views || {};
  /* the arm the headline cards compare against A0 */
  var COMPARE = "GreenWave_v2";
  var BASE = "A0_fixed";

  /* the mean has no frames, so the player always shows seed 9004 for it */
  function shownScen() {
    var sc = (M.F && M.F.state && M.F.state.scenario) || "mean";
    return sc === "mean" ? "s9004" : sc;
  }

  function armLabel(id) {
    var arms = M.F.arms();
    for (var i = 0; i < arms.length; i++) if (arms[i].id === id) return arms[i].label;
    return id;
  }

  var KPI_LIST = [
    { id: "avg_wait_s", dec: 1 },
    { id: "p95_wait_s", dec: 1 },
    { id: "amb_timeloss_mean_s", dec: 1 },
    { id: "throughput_veh_h", dec: 0 },
    { id: "n_unfinished", dec: 0 },
    { id: "co2_g_per_veh_km", dec: 1 }
  ];

  /* decorative, aria-hidden wave: texture, not a data series */
  var AMBIENT = '<svg class="ambient" aria-hidden="true" viewBox="0 0 200 26" preserveAspectRatio="none"><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17"/><path d="M0 17 Q10 8 20 17 T40 17 T60 17 T80 17 T100 17 T120 17 T140 17 T160 17 T180 17 T200 17" transform="translate(200 0)"/></svg>';

  /* Honest safety line: A3-A6 are RL arms and do record collisions, so the
     count is printed rather than hidden. */
  function safetyText(scen) {
    var rows = M.F.safety(scen);
    var bad = [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].n_collisions > 0) {
        bad.push(rows[i].arm + " " + rows[i].n_collisions +
          " (" + rows[i].n_avoidable + " avoidable)");
      }
    }
    if (!rows.length) return "";
    if (!bad.length) return "Safety: no collisions in any arm for this scenario.";
    var head = scen === "mean" ? "Safety: mean collisions per run - "
                               : "Safety: collisions recorded in ";
    var tail = scen === "mean"
      ? " - averaged over the five seeds. Every arm keeps the shield invariants at zero violations."
      : " - reported, not hidden. Every arm keeps the shield invariants at zero violations.";
    return head + bad.join(", ") + tail;
  }

  function kpiCard(k) {
    var rec = M.F.record(COMPARE, k.id);
    var base = M.F.record(BASE, k.id);
    var d = M.F.delta(COMPARE, k.id);
    var unit = rec ? rec.unit : M.F.unit(k.id);
    /* no EV in this route file means no number at all - show a dash, not 0 s */
    var has = rec && rec.value !== null && rec.value !== undefined;
    var valHTML = has
      ? "<span class=\"kpi-val\">" + M.F.num(rec.value, k.dec) + "</span><span class=\"kpi-unit\">" + unit + "</span>"
      : "<span class=\"kpi-val missing\">&#8212;</span><span class=\"tag\">" +
        (k.id === "amb_timeloss_mean_s" ? "no EV in this seed"
          : k.id === "co2_g_per_veh_km" ? "5-seed mean only" : "no data") + "</span>";
    var baseTxt = base && base.value !== null && base.value !== undefined
      ? M.F.num(base.value, k.dec) + " " + unit : "\u2014";
    return "<article class=\"kpi\">" +
      "<div class=\"kpi-label\">" + M.F.label(k.id) + "</div>" +
      "<div class=\"kpi-row\">" + valHTML + (has ? M.F.deltaHTML(d) : "") + "</div>" +
      "<div class=\"kpi-base\">A0 fixed-time " + baseTxt + "</div>" +
      AMBIENT +
    "</article>";
  }

  /* Collisions are counted per arm, so there is no percentage to show. */
  function collisionCard() {
    var rows = M.F.safety(M.F.state.scenario);
    var mine = null, base = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].arm === COMPARE) mine = rows[i];
      if (rows[i].arm === BASE) base = rows[i];
    }
    var n = mine && mine.n_collisions !== null ? mine.n_collisions : null;
    var foot = "A0 fixed-time " + (base && base.n_collisions !== null ? base.n_collisions : "\u2014") + " collisions";
    if (mine && mine.n_avoidable) foot += " \u00b7 " + mine.n_avoidable + " avoidable here";
    return "<article class=\"kpi\">" +
      "<div class=\"kpi-label\">Collisions</div>" +
      "<div class=\"kpi-row\">" + (n === null
        ? "<span class=\"kpi-val missing\">&#8212;</span>"
        : "<span class=\"kpi-val\">" + M.F.num(n, n % 1 ? 1 : 0) + "</span><span class=\"kpi-unit\">events</span>") +
      "</div>" +
      "<div class=\"kpi-base\">" + foot + "</div>" +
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
          "<p class=\"cmp-empty\" data-role=\"cmp-empty\" hidden>No recorded replay for this seed. Only the seeds below were exported, so pick one to watch a run.</p>" +
          "<div class=\"card-sub cmp-note\">pick from the recorded runs below - hover a vehicle for its speed and state. " +
            "Every junction runs two phases, north-south then east-west, with three seconds of yellow and a short all-red between them. " +
            "Both runs use the same route file and seed on the grid2x2 street grid, so the only difference is the controller. " +
            "The signal head on the map is a bar; the lit side (with a dot) is the approach that holds the green, and the number beside it is the seconds until the light changes.</div>" +
          "<div data-role=\"player\"></div>" +
          "<div class=\"cmp-baseline\" data-role=\"baseline\"></div>" +
        "</div>" +

        "<div class=\"section-head minor\">" +
          "<h2>Key metrics</h2>" +
          "<span class=\"hint\">GreenWave v2 against the A0 fixed-time baseline, same seed</span>" +
        "</div>" +
        "<div class=\"kpi-grid\" data-role=\"kpis\">" + KPI_LIST.map(kpiCard).join("") + collisionCard() + "</div>" +
        "<p class=\"safety-note\" data-role=\"safety\"></p>" +

        "<div class=\"section-head minor\">" +
          "<h2>Ablation: average wait by arm</h2>" +
          "<span class=\"hint\">whiskers are 95% CI across seeds</span>" +
        "</div>" +
        "<div class=\"chart\" data-role=\"chart\"></div>";

      this.playerHost = root.querySelector("[data-role=player]");
      this.playerArms = null;
      this.playerAlive = null;
      this.renderCompare(root);
      this.baseline(root);
      this.mountPlayer();
      var sn = root.querySelector("[data-role=safety]");
      if (sn) sn.textContent = safetyText(M.F.state.scenario);
      this.chartHost = root.querySelector("[data-role=chart]");
      M.chart.ablation(this.chartHost, "avg_wait_s");
      M.reveal(root.querySelectorAll(".kpi"), { stagger: .05 });
    },


    /* the two compared arms; only recorded runs are ever offered */
    pick: { a: "A0_fixed", b: "GreenWave_v2" },

    /* arms that actually have frames for this scenario, in display order */
    recordedArms: function (scen) {
      var arms = M.F.arms(), out = [];
      var have = (M.REPLAY_FILES && M.REPLAY_FILES.arms) || {};
      for (var i = 0; i < arms.length; i++) if (have[scen + "|" + arms[i].id]) out.push(arms[i]);
      return out;
    },

    /* seeds that have any replay at all, used when the mean is selected */
    recordedSeeds: function () {
      var keys = Object.keys((M.REPLAY_FILES && M.REPLAY_FILES.arms) || {});
      var seen = {}, out = [];
      for (var i = 0; i < keys.length; i++) {
        var s = keys[i].split("|")[0];
        if (!seen[s]) { seen[s] = 1; out.push(s); }
      }
      return out.sort();
    },

    inList: function (arms, id) {
      for (var i = 0; i < arms.length; i++) if (arms[i].id === id) return true;
      return false;
    },

    /* left side = the baseline we compare against, right = GreenWave v2 */
    defaultA: function (arms, avoid) {
      var order = ["A0_fixed", "A1_actuated", "A3_ppo", "A2_maxpressure",
                   "A4_fixed_evp", "A5_maxpressure_evp", "GreenWave_v1.1"];
      for (var i = 0; i < order.length; i++) {
        if (order[i] !== avoid && this.inList(arms, order[i])) return order[i];
      }
      return arms[0].id;
    },

    defaultB: function (arms, avoid) {
      var order = ["GreenWave_v2", "GreenWave_v1.1", "A4_fixed_evp", "A5_maxpressure_evp", "A1_actuated"];
      for (var i = 0; i < order.length; i++) {
        if (order[i] !== avoid && this.inList(arms, order[i])) return order[i];
      }
      for (var j = 0; j < arms.length; j++) if (arms[j].id !== avoid) return arms[j].id;
      return arms[0].id;
    },

    optionsFor: function (arms, sel) {
      var html = "";
      for (var i = 0; i < arms.length; i++) {
        html += "<option value=\"" + arms[i].id + "\"" + (arms[i].id === sel ? " selected" : "") + ">" +
          arms[i].label + " - " + arms[i].id + "</option>";
      }
      return html;
    },

    renderCompare: function (root) {
      var self = this;
      var arms = this.recordedArms(shownScen());
      var aSel = root.querySelector("[data-role=arm-a]");
      var bSel = root.querySelector("[data-role=arm-b]");
      var empty = root.querySelector("[data-role=cmp-empty]");
      var wrap = root.querySelector("[data-role=cmp]");
      var base = root.querySelector("[data-role=baseline]");
      if (!aSel || !bSel) return;

      /* nothing recorded for this seed: say so and stop, no empty panes */
      if (!arms.length) {
        if (wrap) wrap.hidden = true;
        if (empty) {
          var seeds = this.recordedSeeds().map(function (s) { return "seed " + s.replace(/^s/, ""); }).join(", ");
          empty.hidden = false;
          empty.textContent = "No recorded replay for this seed. Only " + seeds +
            " were exported, so pick one of those in the seed menu above.";
        }
        this.playerArms = null;
        this.noReplay = true;
        if (base) base.textContent = "No replay to describe for this seed.";
        return;
      }
      if (wrap) wrap.hidden = false;
      if (empty) empty.hidden = true;
      this.noReplay = false;

      /* a stored pick may not exist in this seed (A0 has no 9003 run, etc.) */
      var a = this.pick.a, b = this.pick.b;
      if (!this.inList(arms, a)) a = this.defaultA(arms, b);   /* fall back to what is recorded */
      if (!this.inList(arms, b) || b === a) b = this.defaultB(arms, a);
      if (a === b && arms.length > 1) a = this.defaultA(arms, b);
      this.pick.a = a;
      this.pick.b = b;

      aSel.innerHTML = this.optionsFor(arms, a);
      bSel.innerHTML = this.optionsFor(arms, b);
      aSel.value = a;
      bSel.value = b;
      this.playerArms = [a, b];             /* the pick the player should mount */
      if (aSel.dataset.bound) return;      /* bound once per mount */
      aSel.dataset.bound = "1";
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
      this.playerAlive = null;              /* the picked pairing changed */
      this.baseline(root);
      this.mountPlayer();
    },

    /* Name both sides in full: the split defaults to A0 fixed-time vs GreenWave
       v2, the same pair the cards above compare. */
    baseline: function (root) {
      var el = root.querySelector("[data-role=baseline]");
      if (!el) return;
      if (this.noReplay) { el.textContent = "No replay to describe for this seed."; return; }
      el.textContent = "Left: " + armLabel(this.pick.a) + " (" + this.pick.a + ") · " +
        "Right: " + armLabel(this.pick.b) + " (" + this.pick.b + ") · " +
        (M.F.state.scenario === "mean"
          ? "the 5-seed mean has no replay of its own - playing seed 9004 (rush hour)"
          : M.F.scenarioLabel(M.F.state.scenario)) +
        (this.pick.a === BASE && this.pick.b === COMPARE ? ""
          : " · the cards above compare GreenWave v2 with A0 fixed-time instead");
    },

    mountPlayer: function () {
      var host = this.playerHost;
      if (!host) return;
      /* no recorded run for this seed, or this exact pairing is already up */
      if (!this.playerArms) {
        if (this.player) { this.player.destroy(); this.player = null; }
        host.innerHTML = "";
        return;
      }
      if (this.playerAlive && this.playerAlive === this.pick.a + "|" + this.pick.b + "|" + shownScen()) return;
      if (this.player) {                    /* rebuild: the pairing changed */
        this.player.destroy();
        this.player = null;
      }
      host.innerHTML = "";
      if (!M.SplitReplay) {
        host.innerHTML = "<div class=\"empty\">Replay player not loaded.</div>";
        return;
      }
      this.playerArms = [this.pick.a, this.pick.b];
      this.playerAlive = this.pick.a + "|" + this.pick.b + "|" + shownScen();
      this.player = new M.SplitReplay(host, { arms: this.playerArms, scenario: shownScen() });
      if (M.motion) M.motion.upgrade(host);
    },

    refresh: function (root) {
      var host = root && root.querySelector ? root : document.getElementById("view");
      var kp = host.querySelector("[data-role=kpis]");
      if (kp) kp.innerHTML = KPI_LIST.map(kpiCard).join("") + collisionCard();
      var sn = host.querySelector("[data-role=safety]");
      if (sn) sn.textContent = safetyText(M.F.state.scenario);
      var ch = host.querySelector("[data-role=chart]");
      if (ch) M.chart.ablation(ch, "avg_wait_s");
      var hint = host.querySelector("[data-role=hint]");
      if (hint) hint.textContent = "same route, same demand, paired seeds - " + M.F.scenarioLabel(M.F.state.scenario);
      /* a new scenario means different replays, so the selectors and the
         player are rebuilt rather than left showing the old pairing */
      if (host.querySelector("[data-role=cmp]")) {
        this.renderCompare(host);
        this.baseline(host);
        this.mountPlayer();
      }
      M.reveal(host.querySelectorAll(".kpi"), { stagger: .04 });
    },

    unmount: function () {
      if (this.player) { this.player.destroy(); this.player = null; }
      this.playerAlive = null;
    }
  };
})(window.M3);
