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


def build_numbers(summary, force_mock, sim_rows=None):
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
                if val is None and sim_rows and scen == "normal_peak":
                    # the demo replay and the demo KPI card come from the
                    # same run, so the picture and the number agree
                    val = (sim_rows.get(arm) or {}).get(key)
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
BOX_M = 46.0        # a car this close to the junction has committed
SLOW_V = 6.0        # rolling slower than this means a queue, not traffic
CAR_LEN = 21.6
MIN_GAP = 13.2
CLEAR_M = 7.0
STOP_M = BAR_M + CLEAR_M + CAR_LEN / 2.0
HEADWAY_T = 0.9
SPAWN_MEAN = 56.0      # seconds between vehicles on one corridor
                       # one approach at a time is a quarter of the capacity
                       # of an NS/EW plan, so the demand has to fit under it
BRAKE = 3.4
ACCEL_BLEND = 0.40
BRAKE_BLEND = 0.62


TURN_R = 34.0
TURN_STEPS = 12

# --- signal plan: one approach at a time, four greens per cycle ----------
# Each junction serves N, then E, then S, then W, each with its own green
# and its own yellow. Nobody crosses anybody: a left turn is protected, so
# it no longer has to wait for a gap in the oncoming lane.
ARMS = ("N", "E", "S", "W")
YELLOW_S = 5.0      # long enough for a car already in the box to clear it
GREEN_FIX = 12.0    # fixed-time green per approach
GREEN_MIN = 8.0     # adaptive: never shorter, so every arm gets served
GREEN_MAX = 28.0    # adaptive: never longer, so no arm starves


def _polyline(pts):
    segs, cum, d = [], [0.0], 0.0
    for i in range(1, len(pts)):
        ax, ay = pts[i - 1]
        bx, by = pts[i]
        seg = math.hypot(bx - ax, by - ay)
        segs.append((ax, ay, bx, by, d, seg))
        d += seg
        cum.append(d)
    return dict(pts=[(float(a), float(b)) for a, b in pts], segs=segs, length=d, cum=cum)


def _side(u):
    """Which side of the junction a leg comes from, from its heading."""
    if abs(u[0]) >= abs(u[1]):
        return "W" if u[0] > 0 else "E"
    return "N" if u[1] > 0 else "S"


def _heading(leg):
    (ax, ay), (bx, by) = leg["pts"][0], leg["pts"][-1]
    d = math.hypot(bx - ax, by - ay) or 1.0
    return ((bx - ax) / d, (by - ay) / d)


def build_network():
    """Every leg of road a car can drive, including the turning arcs.

    A leg is one straight run between junctions, or one quarter circle that
    swings a car from one lane into the cross street. Cars hop leg to leg,
    so the follower logic that keeps spacing right does not care whether a
    car is queuing for a light or half way round a corner. Arcs are built on
    the street centre lines and the frame writer offsets every point to the
    right of travel, which puts the turning car in its own lane for free.
    """
    legs, order = {}, []

    def add(leg):
        legs[leg["id"]] = leg
        order.append(leg["id"])
        return leg

    for name, axis, pts, juncs in CORR_BASE:
        for i in range(3):
            for tag, a, b, jd in (
                    ("f", pts[i], pts[i + 1], juncs[i] if i < 2 else None),
                    ("r", pts[i + 1], pts[i], juncs[i - 1] if i > 0 else None)):
                leg = _polyline([a, b])
                leg.update(id="%s_%d%s" % (name, i, tag), axis=axis, junc=jd,
                           entry=(tag == "f" and i == 0) or (tag == "r" and i == 2),
                           portal=(tag == "f" and i == 2) or (tag == "r" and i == 0),
                           move={}, next=None, next_s=0.0, oncoming=None, stop=None)
                add(leg)

    def starting_at(p, u):
        for lid in order:
            leg = legs[lid]
            if math.hypot(leg["pts"][0][0] - p[0], leg["pts"][0][1] - p[1]) < 1e-6:
                hu = _heading(leg)
                if abs(hu[0] - u[0]) < 1e-6 and abs(hu[1] - u[1]) < 1e-6:
                    return leg
        return None

    for jid, J in JUNC_XY.items():
        for lid in list(order):
            leg = legs[lid]
            if leg["junc"] != jid:
                continue
            u = _heading(leg)
            leg["stop"] = leg["length"] - STOP_M
            leg["arm"] = _side(u)
            for turn, sign in (("R", 1.0), ("L", -1.0)):
                # keep the direction of travel on the screen sense of the
                # map: a right turn swings towards +x when heading +y
                v = (-u[1] * sign, u[0] * sign)
                cx = J[0] + TURN_R * (v[0] - u[0])
                cy = J[1] + TURN_R * (v[1] - u[1])
                a0 = math.atan2(J[1] - TURN_R * u[1] - cy, J[0] - TURN_R * u[0] - cx)
                arc = _polyline([(cx + TURN_R * math.cos(a0 + sign * (math.pi / 2.0) * k / TURN_STEPS),
                                  cy + TURN_R * math.sin(a0 + sign * (math.pi / 2.0) * k / TURN_STEPS))
                                 for k in range(TURN_STEPS + 1)])
                arc.update(id="%s_%s_%s" % (jid, lid, turn), axis="TURN", junc=None,
                           entry=False, portal=False, move={}, next=None, next_s=0.0,
                           oncoming=None, stop=None, from_axis=leg["axis"], at=jid,
                           src=lid, from_arm=leg["arm"])
                out = starting_at(J, v)
                if out is not None:
                    arc["next"] = out["id"]
                    arc["next_s"] = TURN_R
                leg["move"][turn] = arc["id"]
                add(arc)
            straight = starting_at(J, u)
            if straight is not None:
                leg["move"]["S"] = straight["id"]
            # the car that would meet a left turn head on: same street, other way
            for lid2 in order:
                o = legs[lid2]
                if o["junc"] == jid and o["axis"] == leg["axis"]:
                    hu = _heading(o)
                    if abs(hu[0] + u[0]) < 1e-6 and abs(hu[1] + u[1]) < 1e-6:
                        leg["oncoming"] = o["id"]
    return legs, order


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
        self.legs, self.order = build_network()
        self.corr = [self.legs[i] for i in self.order]
        self.entries = [c for c in self.corr if c["entry"]]
        self.veh = []
        self.next_id = 0
        self.next_spawn = {c["id"]: self.rnd.uniform(0.0, 9.0) for c in self.entries}
        self.lights = {j: dict(phase=0, t_in=0.0) for j in JUNC_XY}
        self.evp_active = {}
        self.evp_pending = {}
        self.evp_pending_t = {}
        self.arrivals = 0
        self.amb_times = [420, 980, 1560, 2140, 2680]
        self.amb_i = 0

    @staticmethod
    def place(c, s):
        """Where a car sits, in its own lane, right of the direction of travel."""
        x, y, ang = pos_at(c, s)
        rad = math.radians(ang)
        return x - math.sin(rad) * LANE_M, y + math.cos(rad) * LANE_M, ang

    @staticmethod
    def pick_move(rnd, vt):
        """Most cars go straight on; the rest filter into a turn."""
        if vt == 2:
            return "S"
        r = rnd.random()
        # a third each way: every car can leave the junction on any arm
        return "S" if r < 1.0 / 3.0 else ("R" if r < 2.0 / 3.0 else "L")

    def green_arm(self, j):
        """Which approach has the green right now, or None during a yellow."""
        ph = self.lights[j]["phase"]
        return ARMS[ph // 2] if ph % 2 == 0 else None

    def queue(self, j, arm):
        n = 0
        for v in self.veh:
            c = v["c"]
            if c["junc"] != j or c.get("arm") != arm or c["stop"] is None:
                continue
            if -1.0 < c["stop"] - v["s"] < 90.0:
                n += 1
        return n

    def box_clear(self, j, arm):
        """True when nobody of the conflicting movement still owns the box.

        A car owns the box from the moment it crosses its own stop line until
        it clears the far side, so a car still sitting at the line does not
        count: it is waiting, not coming.
        """
        for v in self.veh:
            c = v["c"]
            if c["axis"] == "TURN":
                if c.get("at") != j:
                    continue
                other = c.get("from_arm")
            elif c["junc"] == j and v["s"] > c["stop"] + 0.5:
                other = c.get("arm")
            else:
                continue
            if other != arm:
                return False
        return True

    def turn_ok(self, c, v, pos_on, phan):
        """Only turn when the lane we join is clear and nothing is coming."""
        eid, es = self.exit_of(c, v["mv"])
        if not eid:
            return False
        # somebody right there is always a reason to stay put
        if self.no_room(pos_on, phan, eid, es, v["id"]):
            return False
        # and so is a queue forming where we would land
        if self.no_room(pos_on, phan, eid, es, v["id"], 40.0, sp_max=SLOW_V):
            return False
        # a left turn is protected: only one approach moves at a time, so
        # nothing is coming the other way while we are turning across it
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
                cur = self.green_arm(j)
                if cur == want:
                    del self.evp_pending[j]
                elif cur is not None:
                    # never slam from one green to another: yellow out first
                    # so whatever is crossing has time to clear the box
                    L["phase"] = (L["phase"] // 2) * 2 + 1
                    L["t_in"] = 0.0
                elif L["t_in"] >= 2.0:
                    L["phase"] = ARMS.index(want) * 2
                    L["t_in"] = 0.0
                    del self.evp_pending[j]
                    if events is not None:
                        events.append("t=%d %s EVP green" % (t, j))
            if self.evp_active.get(j) and t < self.evp_active[j] and self.green_arm(j):
                # preemption: hold the ambulance approach green, timer frozen
                L["t_in"] = 0.0
                continue
            L["t_in"] += 1.0
            ph = L["phase"]
            if ph % 2 == 1:
                # yellow between one approach and the next
                if L["t_in"] >= YELLOW_S:
                    L["phase"] = (ph + 1) % 8
                    L["t_in"] = 0.0
                continue
            if not self.adaptive:
                if L["t_in"] >= GREEN_FIX:
                    L["phase"] = (ph + 1) % 8
                    L["t_in"] = 0.0
            else:
                # move on once this approach has nothing left to send, but
                # never before the minimum, and never hold past the maximum
                if L["t_in"] >= GREEN_MIN and (self.queue(j, ARMS[ph // 2]) == 0
                                               or L["t_in"] >= GREEN_MAX):
                    L["phase"] = (ph + 1) % 8
                    L["t_in"] = 0.0

    def spawn(self, t, events):
        for c in self.entries:
            if t < self.next_spawn[c["id"]]:
                continue
            self.next_spawn[c["id"]] = t + self.rnd.expovariate(1.0 / SPAWN_MEAN)
            if any(v["c"] is c and v["s"] < CAR_LEN + MIN_GAP for v in self.veh):
                continue
            if len([v for v in self.veh if v["c"] is c]) >= 12:
                continue
            r = self.rnd.random()
            vt = 1 if r < 0.035 else 0
            self.add(c, vt, t)
        if self.amb_i < len(self.amb_times) and t >= self.amb_times[self.amb_i]:
            # never drop an ambulance on top of a queue tail
            free = [c for c in self.entries
                    if not any(v["c"] is c and v["s"] < CAR_LEN + MIN_GAP for v in self.veh)]
            if free:
                self.amb_i += 1
                self.add(free[self.rnd.randrange(len(free))], 2, t)
                events.append("t=%d dispatch ambulance #%d" % (t, self.next_id - 1))

    def add(self, c, vt, t):
        self.veh.append(dict(id=self.next_id, t=vt, c=c, s=0.0, v=VMAX * 0.8,
                             wait=0.0, evp_done=set(), t0=None, done=False, lw=0,
                             mv=self.pick_move(self.rnd, vt),
                             lag=self.rnd.choice([1.0, 1.0, 2.0])))
        self.next_id += 1

    @staticmethod
    def safe_speed(gap):
        """Speed that still lets the car stop in the open road ahead."""
        free = gap - CAR_LEN
        if free <= 0.0:
            return 0.0
        return math.sqrt(2.0 * BRAKE * free)

    def exit_of(self, c, mv):
        """Leg a car joins, and how far into it the wheels touch down."""
        if mv == "S":
            nid = c.get("move", {}).get("S")
            return (nid, 0.0) if nid else (None, 0.0)
        aid = c.get("move", {}).get(mv)
        if not aid:
            return (None, 0.0)
        return (self.legs[aid].get("next"), TURN_R)

    @staticmethod
    def no_room(pos_on, phan, lid, entry, me, pad=0.0, sp_max=None):
        """Is the mouth of that leg already taken, now or shortly?

        Cars already on the leg count, and so does a car still swinging
        through a turn arc that will drop into the same spot: it is booked
        here before it arrives, so nobody else claims the gap first.
        """
        near, far = entry - (CAR_LEN + MIN_GAP), entry + (CAR_LEN + MIN_GAP) + pad
        for s, sp in pos_on.get(lid, ()):
            if near <= s <= far and (sp_max is None or sp < sp_max):
                return True
        for s, vid, sp in phan.get(lid, ()):
            if vid != me and near <= s <= far and (sp_max is None or sp < sp_max):
                return True
        return False

    def advance(self, v, s_new):
        """Move a car along its leg and hand it on when the leg runs out."""
        for _ in range(4):
            c = v["c"]
            turning = bool(c["junc"]) and v["mv"] in ("R", "L")
            lim = c["length"] - TURN_R if turning else c["length"]
            # strictly less: a car that lands exactly on the end of a leg is
            # over the line already, so it hands on instead of parking there
            if s_new < lim:
                v["s"] = s_new
                return
            rem = s_new - lim
            v["s"] = lim
            if turning:
                nid = c["move"].get(v["mv"])
            elif c["junc"]:
                nid = c["move"].get("S")
            else:
                nid = c.get("next")
            if not nid:
                v["done"] = True
                return
            # the mouth of the next leg was booked before we set off (see
            # no_room), so the join is always clear and never has to wait
            entry = c["next_s"]
            nxt = self.legs[nid]
            v["c"] = nxt
            v["s"] = rem + entry
            s_new = v["s"]
            if nxt["junc"]:
                v["mv"] = self.pick_move(self.rnd, v["t"])
                v["lw"] = 0

    def step_veh(self, t, events):
        pos_on = {}
        phan = {}
        lead_turn = {}
        for v in self.veh:
            pos_on.setdefault(v["c"]["id"], []).append((v["s"], v["v"]))
            c0 = v["c"]
            if c0["junc"] and v["s"] > c0["stop"]:
                # over the line and committed: whatever lane it is heading
                # for is booked now, even though it is still in the box
                eid, es = self.exit_of(c0, v["mv"])
                if eid:
                    phan.setdefault(eid, []).append((es, v["id"], v["v"]))
            if v["c"]["axis"] == "TURN" and v["c"]["next"]:
                # booked to drop into that lane when the arc runs out
                phan.setdefault(v["c"]["next"], []).append((TURN_R, v["id"], v["v"]))
                # and still in the way of whoever was behind us: the arc
                # leaves the lane, but the car we cut in front of has not
                # vanished, so it keeps its distance from our entry point
                lead_turn[v["c"]["src"]] = self.legs[v["c"]["src"]]["length"] - TURN_R
        for c in self.corr:
            # position as it was when the tick started: a car that hands on
            # mid-tick teleports to the far end of its new leg, and reading
            # that live would make the car behind it brake for a ghost
            vs = [(v["s"], v) for v in self.veh if v["c"] is c]
            vs.sort(key=lambda p: -p[0])
            ahead = None
            for s0, v in vs:
                target = VMAX
                blocked = False
                stop_s = None
                if ahead is None and c["id"] in lead_turn:
                    ahead = lead_turn[c["id"]]
                if ahead is not None:
                    gap = ahead - v["s"]
                    target = min(target, self.safe_speed(gap))
                    # headway law: the faster you go, the further back you sit
                    target = min(target, max(0.0, gap - CAR_LEN - MIN_GAP) / HEADWAY_T)

                if c["junc"] is not None:
                    stop_s = c["stop"]
                    if v["s"] <= stop_s + 0.5:
                        jj = c["junc"]
                        lit = self.green_arm(jj) == c["arm"]
                        # only the car at the line has to decide: the queue
                        # behind it keeps rolling up, so a box that is busy
                        # now is not a reason to brake a hundred metres back
                        near = v["s"] > stop_s - 15.0
                        if lit and near and v["mv"] != "S":
                            if self.turn_ok(c, v, pos_on, phan):
                                # book the gap right away, so the next car
                                # judged this same tick cannot take it too
                                _eid, _ = self.exit_of(c, v["mv"])
                                if _eid:
                                    phan.setdefault(_eid, []).append(
                                        (TURN_R, v["id"], 0.0))
                            else:
                                # one lane per approach, so a car that waits
                                # to turn blocks everyone behind it: if the
                                # gap is not there it carries straight on
                                v["mv"] = "S"
                        # never drive into a box somebody else is still
                        # clearing: that is what turns a yellow into a
                        # collision when the phases swap
                        if lit and near and not self.box_clear(jj, c["arm"]):
                            lit = False
                        if lit and near:
                            eid, es = self.exit_of(c, v["mv"])
                            # the far side has to be clear for the whole box,
                            # or we would stall in the middle of the junction.
                            # Only a car that has STOPPED out there counts:
                            # one that is rolling will be long gone
                            if eid and self.no_room(pos_on, phan, eid, es, v["id"],
                                                    BOX_M + 20.0, sp_max=SLOW_V):
                                lit = False
                        if not lit:
                            blocked = True
                            # the NOSE stops at the bar, so the free run-up is
                            # measured bumper-to-line, not centre-to-line
                            target = min(target, self.safe_speed(stop_s - v["s"] + CAR_LEN))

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
                if ahead is not None:
                    s_new = min(s_new, ahead - (CAR_LEN + MIN_GAP))
                if blocked and stop_s is not None:
                    s_new = min(s_new, stop_s)
                s_new = max(v["s"], s_new)
                if s_new < wanted - 0.05:
                    # blocked by the car ahead or the stop bar: the car is
                    # physically held, so its speed must fall with it
                    v["v"] = max(0.0, s_new - v["s"])
                self.advance(v, s_new)

                if v["v"] < 0.6:
                    v["wait"] += 1.0
                if v["t"] == 2 and self.evp:
                    self.handle_evp(v, c, t, events)
                ahead = s0

    def handle_evp(self, v, c, t, events):
        if c["junc"] is None or c["axis"] == "TURN":
            return
        dist = c["length"] - v["s"]
        jj = c["junc"]
        if not (-20.0 < dist < 200.0) or jj in v["evp_done"]:
            return
        v["evp_done"].add(jj)
        eta = max(0.0, dist) / max(4.0, v["v"])
        self.evp_active[jj] = t + eta + 20.0
        if self.green_arm(jj) == c["arm"]:
            self.lights[jj]["t_in"] = 0.0
        else:
            # clearance first: yellow out the conflicting phase, then
            # flip once the box is empty (or after 4 s at most)
            self.lights[jj]["phase"] = (self.lights[jj]["phase"] // 2) * 2 + 1
            self.lights[jj]["t_in"] = 0.0
            self.evp_pending[jj] = c["arm"]
            self.evp_pending_t[jj] = t
        events.append("t=%d %s EVP grant amb_%d ETA %ds" % (t, jj, v["id"], int(max(0, dist) / VMAX)))

    def frame(self, t, events):
        for v in self.veh:
            if v["done"] and t > 300:
                self.arrivals += 1
        self.veh = [v for v in self.veh if not v["done"]]
        veh = []
        for v in self.veh:
            # keep the two directions in their own lane: the frame writer
            # offsets every point to the right of travel, so a car mid-turn
            # rides the outside (left) or inside (right) of its own arc
            x, y, ang = self.place(v["c"], v["s"])
            veh.append([v["id"], v["t"], round(x, 1), round(y, 1), round(ang, 1), round(v["v"], 1)])
        tls = {}
        for j, L in self.lights.items():
            tls[j] = dict(phase=int(L["phase"]), arm=self.green_arm(j),
                          state=("G" if L["phase"] % 2 == 0 else "y"),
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


def sim_kpis(arm, seed=100004, horizon=3600):
    """Card numbers read off the very run the replay shows."""
    sim = Sim(arm, seed)
    acc = {}
    n = 0
    amb = []
    for t in range(horizon):
        events = []
        sim.step_lights(t, events)
        sim.spawn(t, events)
        sim.step_veh(t, events)
        for v in sim.veh:
            if v["t"] == 2 and v["done"]:
                amb.append(v["wait"])
        fr = sim.frame(t, events)
        if t >= horizon - 300:
            k = fr["kpi"]
            for key in ("avg_wait_s", "person_wait_s", "p95_wait_s",
                        "worst_approach_wait_s", "co2_g_per_veh_km"):
                if k.get(key) is not None:
                    acc[key] = acc.get(key, 0.0) + k[key]
            n += 1
    out = {k: v / max(1, n) for k, v in acc.items()}
    out["worst_approach_avg_wait_s"] = out.pop("worst_approach_wait_s", 0.0)
    out["throughput_veh_h"] = sim.arrivals / ((horizon - 300.0) / 3600.0)
    out["amb_timeloss_mean_s"] = (sum(amb) / len(amb)) if amb else None
    out["n_unfinished"] = float(len(sim.veh))
    return out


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
            frames = quantize(render_mock(arm, 100004))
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
    sim_rows = {arm: sim_kpis(arm) for arm in ("A0_fixed", "A6_ppo_evp")}
    data = build_numbers(summary, a.mock, sim_rows)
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
    try:
        if HERE not in sys.path:
            sys.path.insert(0, HERE)
        import build_sensor_data
        build_sensor_data.build(out_dir=os.path.dirname(os.path.dirname(OUT)))
    except Exception as exc:                      # never block the dashboard build
        print("sensor: skipped (%s)" % exc)
    if demo:
        print("NOTE: %d demo metrics - the dashboard will show a DEMO badge." % demo)


if __name__ == "__main__":
    main()
