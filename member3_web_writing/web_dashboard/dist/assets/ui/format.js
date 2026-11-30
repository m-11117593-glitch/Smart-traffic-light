/* numbers.js is the single source of every metric on screen. */
window.M3 = window.M3 || {};
(function (M) {
  "use strict";
  var D = M.DATA || { metrics: [], deltas: [], arms: [], scenarios: [], kpis: [] };
  var idx = {}, didx = {}, kmeta = {};
  (D.metrics || []).forEach(function (m) { idx[m.scenario + "|" + m.arm + "|" + m.kpi] = m; });
  (D.deltas || []).forEach(function (d) { didx[d.scenario + "|" + d.arm + "|" + d.kpi] = d; });
  (D.kpis || []).forEach(function (k) { kmeta[k.id] = k; });

  var F = {};
  F.data = D;
  F.kpiMeta = kmeta;
  F.state = { scenario: (D.scenarios && D.scenarios[0] ? D.scenarios[0].id : "normal_peak") };

  F.record = function (arm, kpi, scen) {
    return idx[(scen || F.state.scenario) + "|" + arm + "|" + kpi] || null;
  };
  F.delta = function (arm, kpi, scen) {
    return didx[(scen || F.state.scenario) + "|" + arm + "|" + kpi] || null;
  };
  F.val = function (arm, kpi, scen) {
    var r = F.record(arm, kpi, scen);
    return r ? r.value : null;
  };
  F.label = function (kpi) { return kmeta[kpi] ? kmeta[kpi].label : kpi; };
  F.unit = function (kpi) { return kmeta[kpi] ? kmeta[kpi].unit : ""; };
  F.arms = function () { return D.arms || []; };
  F.scenarios = function () { return D.scenarios || []; };
  F.hasDemo = function () {
    var ms = D.metrics || [];
    for (var i = 0; i < ms.length; i++) { if (ms[i].status !== "live") return true; }
    return false;
  };
  F.hasLive = function () {
    var ms = D.metrics || [];
    for (var i = 0; i < ms.length; i++) { if (ms[i].status === "live") return true; }
    return false;
  };

  F.num = function (v, dec) {
    if (v === null || v === undefined || isNaN(v)) return null;
    var d = (dec === undefined) ? 1 : dec;
    var s = Math.abs(v).toFixed(d);
    var parts = s.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (v < 0 ? "-" : "") + parts.join(".");
  };

  F.missingHTML = function () {
    return "<span class=\"missing\">&#8212;</span> <span class=\"tag\">awaiting M1</span>";
  };

  F.valueHTML = function (rec, dec) {
    if (!rec || rec.value === null || rec.value === undefined) return F.missingHTML();
    return "<span class=\"mono\">" + F.num(rec.value, dec) + "</span>";
  };

  F.chip = function (rec) {
    if (!rec) return "";
    if (rec.status === "live") return "<span class=\"tag tag-live\" title=\"from " + rec.source + "\">M1 data</span>";
    return "<span class=\"tag tag-demo\" title=\"demo value from " + rec.source + ", not a real result\">demo</span>";
  };

  F.pct = function (v) {
    if (v === null || v === undefined) return null;
    var s = Math.abs(v).toFixed(1).replace(/\.0$/, "");
    return (v > 0 ? "+" : v < 0 ? "-" : "") + s + "%";
  };

  /* Down is better for every KPI we show, so the arrow is the cue and not the hue. */
  F.deltaHTML = function (d) {
    if (!d) return "";
    var better = d.value_pct < 0;
    return "<span class=\"delta " + (better ? "better" : "worse") + "\">" +
      "<span class=\"arrow\">" + (better ? "\u25BC" : "\u25B2") + "</span>" +
      F.pct(d.value_pct) + "</span>";
  };

  F.setScenario = function (id) { F.state.scenario = id; };
  F.scenarioLabel = function (id) {
    var ss = D.scenarios || [];
    for (var i = 0; i < ss.length; i++) if (ss[i].id === id) return ss[i].label;
    return id;
  };

  M.F = F;
})(window.M3);
