window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var W = 760, H = 306, PADL = 56, PADR = 16, PADT = 28, PADB = 46;
  /* Bars point at CSS variables so a theme switch needs no re-render. */
  var COLORS = {
    A0_fixed: "var(--bar-a0)",
    A1_actuated: "var(--bar-a1)",
    A2_maxpressure: "var(--bar-a2)",
    A3_ppo: "var(--bar-a3)",
    A4_fixed_evp: "var(--bar-a4)",
    A5_maxpressure_evp: "var(--bar-a5)",
    A6_ppo_evp: "var(--bar-a6)",
    "GreenWave_v1.1": "var(--bar-gw1)",
    GreenWave_v1_1: "var(--bar-gw1)",
    GreenWave_v2: "var(--bar-gw2)"
  };
  /* the two GreenWave arms need a short tick label, A0-A6 already have one */
  var SHORT = { "GreenWave_v1.1": "GW1", GreenWave_v1_1: "GW1", GreenWave_v2: "GW2" };
  var NEUTRAL = "var(--bar-n)";

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c];
    });
  }

  function tipHTML(s) {
    if (s.v === null) return "<b>" + esc(s.label) + "</b><br><span class=\"muted\">no data yet</span>";
    var ci = s.rec.ci;
    var out = "<b>" + esc(s.label) + "</b><br>" +
      M.F.num(s.v, 1) + " " + esc(s.rec.unit || "") +
      (ci ? "<br><span class=\"muted\">95% CI " + M.F.num(ci[0], 1) + " - " + M.F.num(ci[1], 1) + "</span>" : "") +
      "<br><span class=\"muted\">" + esc(s.rec.status === "live" ? "recorded run" : "demo values") + "</span>";
    return out;
  }

  M.chart = M.chart || {};
  M.chart.ablation = function (host, kpi) {
    if (!host) return;
    var key = kpi || "avg_wait_s";
    var arms = M.F.arms();
    var scen = M.F.state.scenario;
    var series = arms.map(function (a) {
      var rec = M.F.record(a.id, key, scen);
      return { id: a.id, label: a.label, rec: rec, v: rec ? rec.value : null };
    });
    var maxV = 0;
    series.forEach(function (s) {
      if (s.v === null) return;
      var hi = s.rec.ci ? s.rec.ci[1] : s.v;
      if (hi > maxV) maxV = hi;
    });
    if (!maxV) { host.innerHTML = "<div class=\"empty\">No ablation data yet.</div>"; return; }
    maxV = maxV * 1.16;

    var plotW = W - PADL - PADR, plotH = H - PADT - PADB;
    var slot = plotW / series.length;
    var bw = Math.min(46, slot * 0.48);
    function y(v) { return PADT + plotH - (v / maxV) * plotH; }

    var svg = [];
    svg.push("<svg viewBox=\"0 0 " + W + " " + H + "\" role=\"img\" aria-label=\"Ablation of " + esc(M.F.label(key)) + " by arm\">");

    for (var g = 0; g <= 4; g++) {
      var gv = (maxV / 4) * g;
      var gy = y(gv);
      svg.push("<line class=\"grid-line\" x1=\"" + PADL + "\" y1=\"" + gy.toFixed(1) + "\" x2=\"" + (W - PADR) + "\" y2=\"" + gy.toFixed(1) + "\"/>");
      svg.push("<text class=\"axis\" x=\"" + (PADL - 10) + "\" y=\"" + (gy + 3.5).toFixed(1) + "\" text-anchor=\"end\">" + M.F.num(gv, 0) + "</text>");
    }

    series.forEach(function (s, i) {
      var cx = PADL + slot * i + slot / 2;
      var color = COLORS[s.id] || NEUTRAL;
      if (s.v === null) {
        svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + (PADT + plotH - 8) + "\" text-anchor=\"middle\">n/a</text>");
      } else {
        var top = y(s.v), h = (PADT + plotH) - top;
        var ci = s.rec.ci;
        svg.push("<g class=\"bar-g\" data-tip=\"" + esc(tipHTML(s)) + "\">");
        if (ci) {
          var yh = y(ci[1]), yl = y(ci[0]);
          svg.push("<line x1=\"" + cx + "\" y1=\"" + yh.toFixed(1) + "\" x2=\"" + cx + "\" y2=\"" + yl.toFixed(1) +
            "\" stroke=\"var(--ink)\" stroke-width=\"1.2\" stroke-opacity=\".45\"/>");
          svg.push("<line x1=\"" + (cx - 5) + "\" y1=\"" + yh.toFixed(1) + "\" x2=\"" + (cx + 5) + "\" y2=\"" + yh.toFixed(1) +
            "\" stroke=\"var(--ink)\" stroke-width=\"1.2\" stroke-opacity=\".45\"/>");
          svg.push("<line x1=\"" + (cx - 5) + "\" y1=\"" + yl.toFixed(1) + "\" x2=\"" + (cx + 5) + "\" y2=\"" + yl.toFixed(1) +
            "\" stroke=\"var(--ink)\" stroke-width=\"1.2\" stroke-opacity=\".45\"/>");
        }
        svg.push("<rect class=\"bar\" x=\"" + (cx - bw / 2).toFixed(1) + "\" y=\"" + top.toFixed(1) +
          "\" width=\"" + bw.toFixed(1) + "\" height=\"" + Math.max(1, h).toFixed(1) + "\" rx=\"6\" fill=\"" + color +
          "\" fill-opacity=\"" + (s.id === "GreenWave_v2" ? "1" : "0.8") + "\" style=\"animation-delay:" + (i * 60) + "ms\"/>");
        var labelY = (ci ? y(ci[1]) : top) - 8;
        svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + labelY.toFixed(1) + "\" text-anchor=\"middle\" fill=\"" + color +
          "\" style=\"font-weight:600\">" + M.F.num(s.v, 1) + "</text>");
        svg.push("</g>");
      }
      var short = SHORT[s.id] || s.id.replace("_", " ").slice(0, 2);
      svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + (H - PADB + 20) + "\" text-anchor=\"middle\">" + esc(short) + "</text>");
    });

    svg.push("<text class=\"axis\" x=\"" + (W - PADR) + "\" y=\"" + (PADT - 9) + "\" text-anchor=\"end\">" + esc(M.F.label(key) + " (" + M.F.unit(key) + ")") + "</text>");
    svg.push("</svg>");

    var legend = arms.map(function (a) {
      return "<span><i style=\"background:" + (COLORS[a.id] || NEUTRAL) + "\"></i>" + esc(a.id) + " " + esc(a.label) + "</span>";
    }).join("");

    host.classList.add("chart");
    host.innerHTML = svg.join("") + "<div class=\"legend\">" + legend + "</div>" + "<div class=\"chart-tip\"></div>";

    var tip = host.querySelector(".chart-tip");
    var svgEl = host.querySelector("svg");
    /* grow the bars only while the chart is on screen; leaving the view
       resets them so scrolling back down replays the growth */
    if (svgEl) {
      if (host.__io) { host.__io.disconnect(); host.__io = null; }
      if (window.IntersectionObserver) {
        host.__io = new IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) host.classList.toggle("in-view", entries[i].isIntersecting);
        }, { threshold: 0.35 });
        host.__io.observe(svgEl);
      } else {
        host.classList.add("in-view");
      }
    }
    var hotEl = null;
    var setHot = function (g) {
      if (hotEl === g) return;
      if (hotEl) hotEl.classList.remove("hot");
      hotEl = g;
      if (g) g.classList.add("hot");
      if (svgEl) svgEl.classList.toggle("dimmed", !!g);
    };
    var move = function (e) {
      var g = e.target.closest ? e.target.closest("g[data-tip]") : null;
      setHot(g);
      if (!g) { tip.classList.remove("on"); return; }
      var r = host.getBoundingClientRect();
      tip.innerHTML = g.getAttribute("data-tip");
      tip.classList.add("on");
      var left = Math.min(e.clientX - r.left + 14, Math.max(8, r.width - tip.offsetWidth - 8));
      var top = Math.min(e.clientY - r.top + 14, Math.max(8, r.height - tip.offsetHeight - 8));
      tip.style.left = Math.max(8, left) + "px";
      tip.style.top = Math.max(8, top) + "px";
    };
    if (svgEl) {
      svgEl.addEventListener("pointermove", move);
      svgEl.addEventListener("pointerleave", function () { tip.classList.remove("on"); setHot(null); });
    }
  };
})(window.M3);
