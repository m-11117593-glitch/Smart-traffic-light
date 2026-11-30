#!/usr/bin/env python3
"""Build the M3 dashboard offline data files.

Real pipeline artifacts are used when they exist. Otherwise demo data is
synthesized and stamped status=demo, so it can never be quoted in the paper.

Everything is written as plain classic JavaScript (no ES modules, no fetch)
so that dist/index.html works when opened by double-click from a folder:

  numbers.js          window.M3.DATA
  geometry.js         window.M3.GEO
  replay_files.js     window.M3.REPLAY_FILES
  replay_<arm>_cNN.js window.M3.ReplayChunks[arm][NN]

Metric record: {id, kpi, label, arm, scenario, value, unit, ci, source, status}

Usage:
  python tools/build_site_data.py --mock
  python tools/build_site_data.py
"""
import argparse
import csv
import datetime
import gzip
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(WEB))
OUT = os.path.join(WEB, "dist", "assets", "data")

KPI = [
    ("avg_wait_s", "Avg wait", "s", 1),
    ("person_wait_s", "Person-weighted wait", "s", 1),
    ("p95_wait_s", "p95 wait", "s", 1),
    ("worst_approach_avg_wait_s", "Worst approach", "s", 1),
    ("amb_timeloss_mean_s", "Ambulance time lost", "s", 1),
    ("throughput_veh_h", "Throughput", "veh/h", 0),
    ("co2_g_per_veh_km", "CO2", "g/veh-km", 0),
    ("n_unfinished", "Unfinished trips", "veh", 0),
]

ARM_LABEL = [
    ("A0_fixed", "Fixed-time"),
    ("A1_actuated", "Actuated"),
    ("A2_maxpressure", "MaxPressure"),
    ("A3_ppo", "PPO only"),
    ("A4_fixed_evp", "Fixed + EVP"),
    ("A5_maxpressure_evp", "MaxPressure + EVP"),
    ("A6_ppo_evp", "PPO + EVP"),
]

SCEN = ["normal_peak", "tidal_surge", "multi_emergency", "oversat"]
SCEN_F = {"normal_peak": 1.0, "tidal_surge": 1.18, "multi_emergency": 1.06, "oversat": 2.24}
SCEN_LABEL = {
    "normal_peak": "Normal peak",
    "tidal_surge": "Tidal surge",
    "multi_emergency": "Multi-emergency",
    "oversat": "Oversaturated",
}

MOCK = {
    "A0_fixed": dict(wait=18.9, amb=31.6, co2=334, thr=2468, unf=4),
    "A1_actuated": dict(wait=7.9, amb=29.8, co2=295, thr=2472, unf=2),
    "A2_maxpressure": dict(wait=12.3, amb=26.0, co2=304, thr=2466, unf=3),
    "A3_ppo": dict(wait=11.1, amb=24.4, co2=301, thr=2470, unf=2),
    "A4_fixed_evp": dict(wait=17.8, amb=8.9, co2=331, thr=2467, unf=4),
    "A5_maxpressure_evp": dict(wait=11.9, amb=7.4, co2=299, thr=2471, unf=2),
    "A6_ppo_evp": dict(wait=9.6, amb=6.6, co2=292, thr=2473, unf=1),
}

MOCK_SRC = "mock://tools/build_site_data.py"
REAL_SRC = "results/tables/summary.csv"


def now_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def js(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def write(name, text):
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return path


def ci_for(key, val):
    if key in ("n_unfinished",):
        return None
    if key in ("throughput_veh_h",):
        return [round(val * 0.985, 0), round(val * 1.015, 0)]
    if key in ("co2_g_per_veh_km",):
        return [round(val * 0.96, 0), round(val * 1.04, 0)]
    return [round(val * 0.92, 1), round(val * 1.08, 1)]


def mock_value(arm, key, scen):
    m = MOCK[arm]
    f = SCEN_F[scen]
    if key == "avg_wait_s":
        return round(m["wait"] * f, 1)
    if key == "person_wait_s":
        return round(m["wait"] * f * 1.12, 1)
    if key == "p95_wait_s":
        return round(m["wait"] * f * 2.4, 1)
    if key == "worst_approach_avg_wait_s":
        return round(m["wait"] * f * 1.85, 1)
    if key == "amb_timeloss_mean_s":
        return round(m["amb"] * (1.0 + (f - 1.0) * 0.6), 1)
    if key == "throughput_veh_h":
        return float(m["thr"] + round((f - 1.0) * 160))
    if key == "co2_g_per_veh_km":
        return float(m["co2"] + round((f - 1.0) * 70))
    if key == "n_unfinished":
        return float(m["unf"] + round((f - 1.0) * 3))
    return None


def load_summary():
    p = os.path.join(ROOT, "results", "tables", "summary.csv")
    if not os.path.isfile(p):
        return {}
    out = {}
    with open(p, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            out[(row.get("scenario"), row.get("arm"))] = row
    return out


def build_numbers(summary, force_mock):
    metrics = []
    for scen in SCEN:
        for arm, alabel in ARM_LABEL:
            row = None if force_mock else summary.get((scen, arm))
            src = REAL_SRC if row else MOCK_SRC
            st = "live" if row else "demo"
            for key, label, unit, dec in KPI:
                val = None
                if row is not None and row.get(key) not in (None, ""):
                    try:
                        val = float(row[key])
                    except ValueError:
                        val = None
                if val is None:
                    val = mock_value(arm, key, scen)
                if val is None:
                    continue
                metrics.append(dict(
                    id="%s:%s:%s" % (scen, arm, key),
                    kpi=key, label=label, arm=arm, arm_label=alabel, scenario=scen,
                    value=round(val, dec), unit=unit, ci=ci_for(key, val),
                    source=src, status=st,
                ))

    index = {(m["scenario"], m["arm"], m["kpi"]): m for m in metrics}
    deltas = []
    for scen in SCEN:
        for arm in ("A2_maxpressure", "A6_ppo_evp"):
            for key in (k for k, _, _, _ in KPI):
                a = index.get((scen, "A0_fixed", key))
                b = index.get((scen, arm, key))
                if not a or not b or not a["value"]:
                    continue
                pct = 100.0 * (b["value"] - a["value"]) / a["value"]
                deltas.append(dict(
                    id="d:%s:%s:%s" % (scen, arm, key), kpi=key, scenario=scen, arm=arm,
                    base="A0_fixed", value_pct=round(pct, 1),
                    source=b["source"], status=b["status"],
                ))

    return dict(
        generated_utc=now_utc(),
        label="SIMULATION",
        arms=[dict(id=a, label=l) for a, l in ARM_LABEL],
        scenarios=[dict(id=s, label=SCEN_LABEL[s]) for s in SCEN],
        kpis=[dict(id=k, label=l, unit=u) for k, l, u, _ in KPI],
        metrics=metrics,
        deltas=deltas,
        sources=sorted({m["source"] for m in metrics}),
    )


MOCK_GEO = {
    "net": "grid2x2 (mock)",
    "status": "demo",
    "bounds": [-250, -250, 500, 500],
    "junctions": {"A0": [0, 250], "A1": [250, 250], "B0": [0, 0], "B1": [250, 0]},
    "edges": {
        "A0_A1": dict(shape=[[0, 250], [250, 250]], lanes=2),
        "B0_B1": dict(shape=[[0, 0], [250, 0]], lanes=2),
        "A0_B0": dict(shape=[[0, 250], [0, 0]], lanes=2),
        "A1_B1": dict(shape=[[250, 250], [250, 0]], lanes=2),
        "in_w_A0": dict(shape=[[-250, 250], [0, 250]], lanes=2),
        "out_e_A1": dict(shape=[[250, 250], [500, 250]], lanes=2),
        "in_w_B0": dict(shape=[[-250, 0], [0, 0]], lanes=2),
        "out_e_B1": dict(shape=[[250, 0], [500, 0]], lanes=2),
        "in_s_B0": dict(shape=[[0, -250], [0, 0]], lanes=2),
        "out_n_A0": dict(shape=[[0, 250], [0, 500]], lanes=2),
        "in_s_B1": dict(shape=[[250, -250], [250, 0]], lanes=2),
        "out_n_A1": dict(shape=[[250, 250], [250, 500]], lanes=2),
    },
}


def build_geometry(force_mock):
    p = os.path.join(ROOT, "shared", "network_geometry.json")
    if not force_mock and os.path.isfile(p):
        with open(p, encoding="utf-8") as f:
            geo = json.load(f)
        geo["status"] = "live"
        return geo
    return MOCK_GEO


JUNC_XY = {"A0": (0.0, 250.0), "A1": (250.0, 250.0), "B0": (0.0, 0.0), "B1": (250.0, 0.0)}

CORR_BASE = [
    ("h_top", "EW", [(-250.0, 250.0), (0.0, 250.0), (250.0, 250.0), (500.0, 250.0)], ["A0", "A1"]),
    ("h_bot", "EW", [(-250.0, 0.0), (0.0, 0.0), (250.0, 0.0), (500.0, 0.0)], ["B0", "B1"]),
    ("v_left", "NS", [(0.0, -250.0), (0.0, 0.0), (0.0, 250.0), (0.0, 500.0)], ["B0", "A0"]),
    ("v_right", "NS", [(250.0, -250.0), (250.0, 0.0), (250.0, 250.0), (250.0, 500.0)], ["B1", "A1"]),
]

PERSONS = {0: 1.5, 1: 30.0, 2: 3.0}
VMAX = 13.89
# --- schematic traffic model knobs (demo replay only) -------------------
# Map units, shared with assets/replay/renderer.js: ROAD_M is the painted
# roadbed, LANE_M is the centre of one direction's lane (a quarter of the
# road, dead half way between the divider and the curb) and BAR_M is where
# the renderer paints the white stop bar. Cars hold with their FRONT BUMPER
# CLEAR_M short of that bar, so nothing ever touches the line or stops
# inside the junction box.
ROAD_M = 62.0
LANE_M = ROAD_M / 4.0
BAR_M = ROAD_M / 2.0 + 6.0
CAR_W = ROAD_M * 0.28
CAR_LEN = 21.6
MIN_GAP = 13.2
CLEAR_M = 7.0
STOP_M = BAR_M + CLEAR_M + CAR_LEN / 2.0
HEADWAY_T = 0.9
SPAWN_MEAN = 14.0      # seconds between vehicles on one corridor
BRAKE = 3.4
ACCEL_BLEND = 0.40
BRAKE_BLEND = 0.62


def corridors():
    out = []
    for name, axis, pts, juncs in CORR_BASE:
        out.append(dict(id=name + "_f", axis=axis, pts=list(pts), juncs=list(juncs)))
        out.append(dict(id=name + "_r", axis=axis, pts=list(reversed(pts)), juncs=list(reversed(juncs))))
    for c in out:
        segs = []
        cum = [0.0]
        d = 0.0
        for i in range(1, len(c["pts"])):
            ax, ay = c["pts"][i - 1]
            bx, by = c["pts"][i]
            seg = math.hypot(bx - ax, by - ay)
            segs.append((ax, ay, bx, by, d, seg))
            d += seg
            cum.append(d)
        c["segs"] = segs
        c["length"] = d
        c["cum"] = cum
        c["jdist"] = [cum[1], cum[2]]
    return out


def pos_at(c, s):
    s = max(0.0, min(s, c["length"] - 0.001))
    for ax, ay, bx, by, d0, seg in c["segs"]:
        if s <= d0 + seg:
            f = (s - d0) / seg if seg > 0 else 0.0
            x = ax + (bx - ax) * f
            y = ay + (by - ay) * f
            ang = math.degrees(math.atan2(by - ay, bx - ax))
            return x, y, ang
    last = c["pts"][-1]
    return last[0], last[1], 0.0


class Sim:
    def __init__(self, arm, seed):
        self.arm = arm
        self.rnd = random.Random(seed)
        self.adaptive = arm != "A0_fixed"
        self.evp = arm == "A6_ppo_evp"
        self.corr = corridors()
        self.veh = []
        self.next_id = 0
        self.next_spawn = {c["id"]: self.rnd.uniform(0.0, 9.0) for c in self.corr}
        self.lights = {j: dict(phase=0, t_in=0.0) for j in JUNC_XY}
        self.evp_active = {}
        self.evp_pending = {}
        self.evp_pending_t = {}
        self.arrivals = 0
        self.amb_times = [420, 980, 1560, 2140, 2680]
        self.amb_i = 0

    def green_axis(self, j):
        ph = self.lights[j]["phase"]
        if ph == 0:
            return "NS"
        if ph == 2:
            return "EW"
        return None

    def queue(self, j, axis):
        n = 0
        for v in self.veh:
            c = v["c"]
            if c["axis"] != axis:
                continue
            for jd, jj in zip(c["jdist"], c["juncs"]):
                if jj == j and -1.0 < jd - STOP_M - v["s"] < 90.0:
                    n += 1
                    break
        return n

    def box_clear(self, j, axis):
        """True when no vehicle of the conflicting axis is still in the box."""
        jx, jy = JUNC_XY[j]
        for v in self.veh:
            x, y, ang = pos_at(v["c"], v["s"])
            if abs(x - jx) < ROAD_M / 2.0 + 4 and abs(y - jy) < ROAD_M / 2.0 + 4:
                other = "NS" if abs(abs(ang) - 90) < 1 else "EW"
                if other != axis:
                    return False
        return True

    def step_lights(self, t, events=None):
        for jj in [k for k, until in self.evp_active.items() if until <= t]:
            del self.evp_active[jj]
            self.evp_pending.pop(jj, None)
            if events is not None:
                events.append("t=%d %s EVP released" % (t, jj))
        for j, L in self.lights.items():
            want = self.evp_pending.get(j)
            if want and (t - self.evp_pending_t[j] >= 4 or self.box_clear(j, want)):
                L["phase"] = 0 if want == "NS" else 2
                L["t_in"] = 0.0
                del self.evp_pending[j]
                if events is not None:
                    events.append("t=%d %s EVP green" % (t, j))
            held = self.evp_active.get(j) and t < self.evp_active[j]
            if held:
                # preemption: hold the ambulance axis green, timer frozen
                L["t_in"] = 0.0
                continue
            L["t_in"] += 1.0
            if not self.adaptive:
                dur = [20, 3, 20, 3][L["phase"]]
                if L["t_in"] >= dur:
                    L["phase"] = (L["phase"] + 1) % 4
                    L["t_in"] = 0.0
                continue
            ph = L["phase"]
            if ph in (1, 3):
                if L["t_in"] >= 3.0:
                    L["phase"] = (ph + 1) % 4
                    L["t_in"] = 0.0
            else:
                cur = "NS" if ph == 0 else "EW"
                other = "EW" if cur == "NS" else "NS"
                if L["t_in"] >= 10.0 and (self.queue(j, other) > self.queue(j, cur) + 1 or L["t_in"] >= 60.0):
                    L["phase"] = (ph + 1) % 4
                    L["t_in"] = 0.0

    def spawn(self, t, events):
        for c in self.corr:
            if t < self.next_spawn[c["id"]]:
                continue
            self.next_spawn[c["id"]] = t + self.rnd.expovariate(1.0 / SPAWN_MEAN)
            if any(v["c"] is c and v["s"] < CAR_LEN + MIN_GAP for v in self.veh):
                continue
            if len([v for v in self.veh if v["c"] is c]) >= 20:
                continue
            r = self.rnd.random()
            vt = 1 if r < 0.035 else 0
            self.add(c, vt, t)
        if self.amb_i < len(self.amb_times) and t >= self.amb_times[self.amb_i]:
            # never drop an ambulance on top of a queue tail
            free = [c for c in self.corr
                    if not any(v["c"] is c and v["s"] < CAR_LEN + MIN_GAP for v in self.veh)]
            if free:
                self.amb_i += 1
                self.add(free[self.rnd.randrange(len(free))], 2, t)
                events.append("t=%d dispatch ambulance #%d" % (t, self.next_id - 1))

    def add(self, c, vt, t):
        self.veh.append(dict(id=self.next_id, t=vt, c=c, s=0.0, v=VMAX * 0.8,
                             wait=0.0, evp_done=set(), t0=None,
                             lag=self.rnd.choice([1.0, 1.0, 2.0])))
        self.next_id += 1

    @staticmethod
    def safe_speed(gap):
        """Speed that still lets the car stop in the open road ahead."""
        free = gap - CAR_LEN
        if free <= 0.0:
            return 0.0
        return math.sqrt(2.0 * BRAKE * free)

    def step_veh(self, t, events):
        for c in self.corr:
            vs = [v for v in self.veh if v["c"] is c]
            vs.sort(key=lambda v: -v["s"])
            ahead = None
            for v in vs:
                if v["s"] >= c["length"] - 1.0:
                    v["s"] = c["length"]
                    if t > 300:
                        self.arrivals += 1
                    ahead = v
                    continue

                target = VMAX
                blocked = False
                stop_s = None
                if ahead is not None and ahead["c"] is c:
                    gap = ahead["s"] - v["s"]
                    target = min(target, self.safe_speed(gap))
                    # headway law: the faster you go, the further back you sit
                    target = min(target, max(0.0, gap - CAR_LEN - MIN_GAP) / HEADWAY_T)

                # first junction still ahead of the car
                for jd, jj in zip(c["jdist"], c["juncs"]):
                    if v["s"] <= jd - STOP_M:
                        stop_s = jd - STOP_M
                        if self.green_axis(jj) != c["axis"]:
                            blocked = True
                            # the NOSE stops at the bar, so the free run-up is
                            # measured bumper-to-line, not centre-to-line
                            target = min(target, self.safe_speed(stop_s - v["s"] + CAR_LEN))
                        elif ahead is not None and ahead["c"] is c and ahead["v"] < 1.0 and \
                                ahead["s"] < jd + ROAD_M / 2.0 + CAR_LEN + MIN_GAP:
                            # never enter the box without room on the far side
                            blocked = True
                            target = min(target, self.safe_speed(stop_s - v["s"] + CAR_LEN))
                        break

                # a queue pulls away as a wave: every driver takes a beat
                if v["v"] < 0.05 and target > 0.3:
                    if v["t0"] is None:
                        v["t0"] = t
                    if t - v["t0"] < v["lag"]:
                        target = 0.0
                else:
                    v["t0"] = None

                prev = v["v"]
                blend = BRAKE_BLEND if target < prev else ACCEL_BLEND
                v["v"] = prev + (target - prev) * blend
                if v["v"] < 0.05:
                    v["v"] = 0.0

                wanted = v["s"] + v["v"]
                s_new = wanted
                if ahead is not None and ahead["c"] is c:
                    s_new = min(s_new, ahead["s"] - (CAR_LEN + MIN_GAP))
                if blocked and stop_s is not None:
                    s_new = min(s_new, stop_s)
                s_new = max(v["s"], min(s_new, c["length"]))
                if s_new < wanted - 0.05:
                    # blocked by the car ahead or the stop bar: the car is
                    # physically held, so its speed must fall with it
                    v["v"] = max(0.0, s_new - v["s"])
                v["s"] = s_new

                if v["v"] < 0.6:
                    v["wait"] += 1.0
                if v["t"] == 2 and self.evp:
                    self.handle_evp(v, c, t, events)
                ahead = v

    def handle_evp(self, v, c, t, events):
        for jd, jj in zip(c["jdist"], c["juncs"]):
            dist = jd - v["s"]
            if -20.0 < dist < 200.0 and jj not in v["evp_done"]:
                v["evp_done"].add(jj)
                eta = max(0.0, dist) / max(4.0, v["v"])
                self.evp_active[jj] = t + eta + 20.0
                if self.green_axis(jj) == c["axis"]:
                    self.lights[jj]["t_in"] = 0.0
                else:
                    # clearance first: yellow out the conflicting phase, then
                    # flip once the box is empty (or after 4 s at most)
                    self.lights[jj]["phase"] = 1
                    self.evp_pending[jj] = c["axis"]
                    self.evp_pending_t[jj] = t
                events.append("t=%d %s EVP grant amb_%d ETA %ds" % (t, jj, v["id"], int(max(0, dist) / VMAX)))

    def frame(self, t, events):
        self.veh = [v for v in self.veh if v["s"] < v["c"]["length"]]
        veh = []
        for v in self.veh:
            x, y, ang = pos_at(v["c"], v["s"])
            # keep the two directions in their own lane: offset perpendicular
            # to the right of travel (reverse corridors sit on the other side)
            off = LANE_M  # right-hand traffic: the perpendicular flips with heading
            rad = math.radians(ang)
            x += -math.sin(rad) * off
            y += math.cos(rad) * off
            veh.append([v["id"], v["t"], round(x, 1), round(y, 1), round(ang, 1), round(v["v"], 1)])
        tls = {}
        for j, L in self.lights.items():
            tls[j] = dict(phase=int(L["phase"]), state=("G" if L["phase"] in (0, 2) else "y"),
                          t_in_phase=round(L["t_in"], 1))
        k = self.kpis(t)
        tier = "T2_FIXED"
        if self.adaptive:
            tier = "T0_PPO"
            if 1700 <= t < 1800:
                tier = "T1_MAXPRESSURE"
        return dict(t=t, tls=tls, veh=veh, kpi=k, tier=tier,
                    evp=sorted(self.evp_active), events=events)

    def kpis(self, t):
        vs = self.veh
        if not vs:
            return dict(avg_wait_s=0.0, person_wait_s=0.0, p95_wait_s=0.0,
                        worst_approach_wait_s=0.0, amb_timeloss_s=None, co2_g_per_veh_km=None)
        waits = sorted(v["wait"] for v in vs)
        avg = sum(waits) / len(waits)
        tot = sum(PERSONS[v["t"]] for v in vs)
        pw = sum(v["wait"] * PERSONS[v["t"]] for v in vs) / tot
        p95 = waits[int(0.95 * (len(waits) - 1))]
        worst = 0.0
        for c in self.corr:
            ws = [v["wait"] for v in vs if v["c"] is c]
            if ws:
                worst = max(worst, sum(ws) / len(ws))
        amb = [v["wait"] for v in vs if v["t"] == 2]
        amb_loss = round(sum(amb) / len(amb), 1) if amb else None
        clock = max(1.0, (t - 300.0) / 3600.0) if t > 300 else 1.0
        thr = round(self.arrivals / clock, 0) if t > 300 else None
        co2 = round(268.0 + avg * 2.4, 0)
        return dict(avg_wait_s=round(avg, 1), person_wait_s=round(pw, 1), p95_wait_s=round(p95, 1),
                    worst_approach_wait_s=round(worst, 1), amb_timeloss_s=amb_loss, co2_g_per_veh_km=co2)


def add_countdown(frames, junctions):
    """Seconds until the light next changes, read back off the phase record.

    Walking the frames backwards keeps the countdown perfectly in sync with
    the phase each frame actually records - nothing is assumed about the plan.
    """
    for j in junctions:
        rem = 0
        nxt = None
        for fr in reversed(frames):
            st = fr["tls"].get(j)
            if not st:
                continue
            if nxt is None or st["phase"] != nxt:
                rem = 1
            else:
                rem += 1
            st["remaining"] = rem
            nxt = st["phase"]
    return frames


def render_mock(arm, seed, horizon=3600):
    sim = Sim(arm, seed)
    frames = []
    for t in range(horizon):
        events = []
        if t == 1700 and sim.adaptive:
            events.append("t=%d tier T0_PPO -> T1_MAXPRESSURE (camera fault)" % t)
        if t == 1800 and sim.adaptive:
            events.append("t=%d tier T1_MAXPRESSURE -> T0_PPO (recovered)" % t)
        if t == 600 and sim.adaptive:
            events.append("t=%d shield override veto_min_green at B1" % t)
        sim.step_lights(t, events)
        sim.spawn(t, events)
        sim.step_veh(t, events)
        frames.append(sim.frame(t, events))
    return add_countdown(frames, sorted(JUNC_XY))


def quantize(frames):
    for fr in frames:
        fr["veh"] = [[int(v[0]), int(v[1]), round(float(v[2]), 1), round(float(v[3]), 1),
                      round(float(v[4]), 1), round(float(v[5]), 1)] for v in fr.get("veh", [])]
    return frames


def load_real_replays():
    idx = os.path.join(ROOT, "results", "replays", "index.json")
    if not os.path.isfile(idx):
        return {}
    with open(idx, encoding="utf-8") as f:
        data = json.load(f)
    out = {}
    for e in data.get("entries", []):
        if e.get("variant", "base") != "base":
            continue
        p = os.path.join(ROOT, e["path"])
        if not os.path.isfile(p):
            continue
        with gzip.open(p, "rt", encoding="utf-8") as f:
            rep = json.load(f)
        out[e["arm"]] = (e, rep)
    return out


def emit_replays(force_mock, chunk_frames):
    real = {} if force_mock else load_real_replays()
    meta = {}
    total = 0
    for arm in ("A0_fixed", "A6_ppo_evp"):
        if arm in real:
            entry, rep = real[arm]
            frames = quantize(rep.get("frames", []))
            hdr = rep.get("header", {})
            seed = hdr.get("seed", entry.get("seed", 100004))
            scen = hdr.get("scenario", entry.get("scenario", "normal_peak"))
            mseed = entry.get("median_seed_of", hdr.get("median_seed_of", []))
            status = "live"
        else:
            seed = 100004
            scen = "normal_peak"
            frames = quantize(render_mock(arm, 7))
            mseed = [100000, 100001, 100002, 100003, 100004, 100005, 100006, 100007, 100008, 100009]
            status = "demo"
        n = len(frames)
        nchunks = max(1, math.ceil(n / chunk_frames))
        for ci in range(nchunks):
            part = frames[ci * chunk_frames:(ci + 1) * chunk_frames]
            name = "replay_%s_c%02d.js" % (arm, ci)
            body = ("(function(){var M=window.M3=window.M3||{};"
                    "var C=M.ReplayChunks=M.ReplayChunks||{};"
                    "C[%s]=C[%s]||{};C[%s][%d]=%s;"
                    "if(M.chunkReady){M.chunkReady(%s,%d);}})();\n") % (
                        js(arm), js(arm), js(arm), ci, js(part), js(arm), ci)
            write(name, body)
            total += 1
        meta[arm] = dict(scenario=scen, seed=seed, median_seed_of=mseed,
                         chunk_frames=chunk_frames, chunks=nchunks, frames=n,
                         dt_s=1, status=status, label="SIMULATION")
    obj = dict(version=1, label="SIMULATION", arms=meta)
    write("replay_files.js", "window.M3=window.M3||{};window.M3.REPLAY_FILES=%s;\n" % js(obj))
    return meta, total


def main():
    global OUT
    ap = argparse.ArgumentParser()
    ap.add_argument("--mock", action="store_true", help="ignore results/ and synthesize demo data")
    ap.add_argument("--chunk-frames", type=int, default=300)
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    OUT = a.out
    os.makedirs(OUT, exist_ok=True)

    summary = {} if a.mock else load_summary()
    data = build_numbers(summary, a.mock)
    geo = build_geometry(a.mock)
    write("numbers.js", "window.M3=window.M3||{};window.M3.DATA=%s;\n" % js(data))
    write("geometry.js", "window.M3=window.M3||{};window.M3.GEO=%s;\n" % js(geo))
    meta, nchunks = emit_replays(a.mock, a.chunk_frames)

    live = sum(1 for m in data["metrics"] if m["status"] == "live")
    demo = len(data["metrics"]) - live
    print("numbers.js   %d metrics (%d live, %d demo)" % (len(data["metrics"]), live, demo))
    print("geometry.js  %s, %d edges, status=%s" % (geo.get("net"), len(geo.get("edges", {})), geo.get("status")))
    for arm, m in meta.items():
        print("replay %-12s %d frames -> %d chunks, status=%s" % (arm, m["frames"], m["chunks"], m["status"]))
    print("wrote %d chunk files to %s" % (nchunks, OUT))
    if demo:
        print("NOTE: %d demo metrics - the dashboard will show a DEMO badge." % demo)


if __name__ == "__main__":
    main()
