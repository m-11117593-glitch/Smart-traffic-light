window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var W = 760, H = 306, PADL = 56, PADR = 16, PADT = 28, PADB = 46;
  var COLORS = {
    A0_fixed: "#FF2A85", A1_actuated: "#5C6F8C", A2_maxpressure: "#FF9F1C",
    A3_ppo: "#8B7CFF", A4_fixed_evp: "#FF7AA8", A5_maxpressure_evp: "#FFC46B",
    A6_ppo_evp: "#00E5FF"
  };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c];
    });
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
    var bw = Math.min(48, slot * 0.5);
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
      var color = COLORS[s.id] || "#5C6F8C";
      if (s.v === null) {
        svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + (PADT + plotH - 8) + "\" text-anchor=\"middle\">n/a</text>");
      } else {
        var top = y(s.v), h = (PADT + plotH) - top;
        var ci = s.rec.ci;
        var tip = s.label + ": " + M.F.num(s.v, 1) + " " + (s.rec.unit || "") +
          (ci ? " (95% CI " + M.F.num(ci[0], 1) + " to " + M.F.num(ci[1], 1) + ")" : "") +
          " | source: " + s.rec.source + " | " + s.rec.status;
        svg.push("<g><title>" + esc(tip) + "</title>");
        svg.push("<rect class=\"bar\" x=\"" + (cx - bw / 2).toFixed(1) + "\" y=\"" + top.toFixed(1) +
          "\" width=\"" + bw.toFixed(1) + "\" height=\"" + Math.max(1, h).toFixed(1) + "\" rx=\"3\" fill=\"" + color +
          "\" fill-opacity=\"" + (s.id === "A6_ppo_evp" ? "0.95" : "0.72") + "\" style=\"animation-delay:" + (i * 60) + "ms\"/>");
        if (ci) {
          var yh = y(ci[1]), yl = y(ci[0]);
          svg.push("<line x1=\"" + cx + "\" y1=\"" + yh.toFixed(1) + "\" x2=\"" + cx + "\" y2=\"" + yl.toFixed(1) +
            "\" stroke=\"#E8EEFC\" stroke-width=\"1\" stroke-opacity=\".7\"/>");
          svg.push("<line x1=\"" + (cx - 5) + "\" y1=\"" + yh.toFixed(1) + "\" x2=\"" + (cx + 5) + "\" y2=\"" + yh.toFixed(1) +
            "\" stroke=\"#E8EEFC\" stroke-width=\"1\" stroke-opacity=\".7\"/>");
          svg.push("<line x1=\"" + (cx - 5) + "\" y1=\"" + yl.toFixed(1) + "\" x2=\"" + (cx + 5) + "\" y2=\"" + yl.toFixed(1) +
            "\" stroke=\"#E8EEFC\" stroke-width=\"1\" stroke-opacity=\".7\"/>");
        }
        svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + (top - 8).toFixed(1) + "\" text-anchor=\"middle\" fill=\"" + color + "\">" + M.F.num(s.v, 1) + "</text>");
        svg.push("</g>");
      }
      var short = s.id.replace("_", " ").slice(0, 2);
      svg.push("<text class=\"axis\" x=\"" + cx + "\" y=\"" + (H - PADB + 20) + "\" text-anchor=\"middle\" fill=\"#8FA3C0\">" + esc(short) + "</text>");
    });

    svg.push("<text class=\"axis\" x=\"" + (W - PADR) + "\" y=\"" + (PADT - 9) + "\" text-anchor=\"end\" fill=\"#5C6F8C\">" + esc(M.F.label(key) + " (" + M.F.unit(key) + ")") + "</text>");
    svg.push("</svg>");

    var legend = arms.map(function (a) {
      return "<span style=\"display:inline-flex;align-items:center;gap:6px;font-size:10.5px;color:#8FA3C0;white-space:nowrap\">" +
        "<i style=\"width:8px;height:8px;border-radius:2px;background:" + (COLORS[a.id] || "#5C6F8C") + ";display:inline-block\"></i>" +
        esc(a.id) + " " + esc(a.label) + "</span>";
    }).join("");

    host.innerHTML = svg.join("") + "<div style=\"margin-top:12px;display:flex;flex-wrap:wrap;gap:6px 16px;line-height:1.7\">" + legend + "</div>";
  };
})(window.M3);
