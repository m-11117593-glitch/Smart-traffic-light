#!/usr/bin/env python3
"""Build the dashboard data from real SUMO artefacts (M1 branch `m1-sim-shield`).

Pipeline:
  1. read every run the drivers wrote into results/runs/<scenario>/<seed>/<arm>/
  2. rebuild summary.csv from those kpis.json files (so KPIs and replays agree),
  3. normalise each replay.json.gz into the shape renderer.js expects,
  4. copy grid2x2 network_geometry.json into a mirror root,
  5. call tools/build_site_data.py --root <mirror> so one writer touches dist/.

Nothing here invents a number: KPIs come from metrics.py via run_baseline.py /
evaluate.py / run_evp_ablations.py, frames come from SUMO through traci.
"""
import argparse
import csv
import glob
import gzip
import json
import os
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)

ARMS = ["A0_fixed", "A1_actuated", "A2_maxpressure", "A3_ppo",
        "A4_fixed_evp", "A5_maxpressure_evp", "A6_ppo_evp"]
SCEN = ["normal_peak", "tidal_surge", "multi_emergency", "oversat", "ood_heavy_turns"]
SEED = 100003
TEST_SEEDS = list(range(100000, 100010))
REPLAY_MAX_S = 1800          # clip length; frames keep their real timestamps
REPLAY_CELLS = [(s, a) for s in ("normal_peak", "oversat", "multi_emergency")
                for a in ("A0_fixed", "A2_maxpressure", "A6_ppo_evp")]


def hold_frames(frames, dt):
    """SUMO runs at 1 Hz; the RL recorder samples every 5 s. Repeat each sample
    so the clock stays real and nothing is interpolated in between."""
    if dt == 1:
        return frames
    out = []
    for i, fr in enumerate(frames):
        n = dt if i + 1 < len(frames) else 1
        for k in range(n):
            f2 = dict(fr)
            f2["t"] = fr.get("t", 0) + k
            out.append(f2)
    return out

KPI_COLS = ["avg_wait_s", "person_wait_s", "p95_wait_s", "worst_approach_avg_wait_s",
            "amb_timeloss_mean_s", "throughput_veh_h", "co2_g_per_veh_km", "n_unfinished"]


def net_tables(net_path):
    """{tl: {linkIndex: side}} from the SUMO net connections."""
    root = ET.parse(net_path).getroot()
    jxy = {}
    for j in root.findall("junction"):
        try:
            jxy[j.get("id")] = (float(j.get("x")), float(j.get("y")))
        except (TypeError, ValueError):
            continue
    efrom = {e.get("id"): e.get("from") for e in root.findall("edge")}
    links = {}
    for c in root.findall("connection"):
        tl = c.get("tl")
        if not tl or c.get("linkIndex") is None:
            continue
        u = efrom.get(c.get("from"))
        if u is None or tl not in jxy or u not in jxy:
            continue
        jx, jy = jxy[tl]
        ux, uy = jxy[u]
        if abs(uy - jy) >= abs(ux - jx):
            side = "N" if uy > jy else "S"
        else:
            side = "E" if ux > jx else "W"
        links.setdefault(tl, {})[int(c.get("linkIndex"))] = side
    return links


def green_arm(state, sides):
    votes = {}
    for i, side in sides.items():
        if i < len(state) and state[i] in "Gg":
            votes[side] = votes.get(side, 0) + 1
    if not votes:
        return None
    return sorted(votes.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]


def run_ends(frames):
    """{tl: {t: end_of_current_state_run}} - a controller-agnostic countdown."""
    series = {}
    for fr in frames:
        t = fr.get("t", 0)
        for tl, st in (fr.get("tls") or {}).items():
            if isinstance(st, dict):
                series.setdefault(tl, []).append((t, st.get("state") or ""))
    out = {}
    for tl, seq in series.items():
        ends = {}
        i, n = 0, len(seq)
        while i < n:
            j = i
            while j + 1 < n and seq[j + 1][1] == seq[i][1]:
                j += 1
            end_t = seq[j][0]
            for k in range(i, j + 1):
                ends[seq[k][0]] = end_t
            i = j + 1
        out[tl] = ends
    return out


def normalise(frames, sides, max_s=REPLAY_MAX_S):
    """Add {arm, remaining} to every tls sample and clip the clip length."""
    ends = run_ends(frames)
    out = []
    for fr in frames:
        t = fr.get("t", 0)
        if t > max_s:
            continue
        tls = {}
        for tl, st in (fr.get("tls") or {}).items():
            if not isinstance(st, dict):
                continue
            state = st.get("state") or ""
            entry = dict(state=state, phase=st.get("phase"), t_in_phase=st.get("t_in_phase"))
            arm = green_arm(state, sides.get(tl) or {})
            if arm:
                entry["arm"] = arm
            end = (ends.get(tl) or {}).get(t)
            if end is not None:
                entry["remaining"] = max(0, int(round(end - t)))
            tls[tl] = entry
        frame = {k: v for k, v in fr.items() if k != "vehicle_ids"}
        frame["tls"] = tls
        out.append(frame)
    return out


def build_summary(runs_root, dst):
    """Rebuild summary.csv from the run directories the drivers produced."""
    rows = []
    for scen in SCEN:
        for arm in ARMS:
            k = os.path.join(runs_root, scen, str(SEED), arm, "kpis.json")
            if not os.path.isfile(k):
                continue
            with open(k, encoding="utf-8") as fh:
                d = json.load(fh)
            row = dict(scenario=scen, arm=arm)
            for c in KPI_COLS:
                v = d.get(c)
                row[c] = "" if v is None else v
            rows.append(row)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["scenario", "arm"] + KPI_COLS)
        w.writeheader()
        w.writerows(rows)
    return len(rows)


def build_safety(runs_root, dst):
    """Collision counts per cell, for the honest footnote on A3-A6."""
    out = []
    for scen in SCEN:
        for arm in ARMS:
            p = os.path.join(runs_root, scen, str(SEED), arm, "collisions.json")
            if not os.path.isfile(p):
                continue
            with open(p, encoding="utf-8") as fh:
                d = json.load(fh)
            out.append(dict(scenario=scen, arm=arm,
                            n_collisions=int(d.get("n_collisions", 0) or 0),
                            n_avoidable=int(d.get("n_collisions_avoidable", 0) or 0)))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=os.path.join(os.environ.get("TEMP", "/tmp"), "m2_sim_shield_ref"))
    ap.add_argument("--work", default=os.path.join(os.environ.get("TEMP", "/tmp"), "m3_grid_out"))
    ap.add_argument("--chunk-frames", type=int, default=300)
    a = ap.parse_args()

    net = os.path.join(a.source, "member1_sim_shield", "sumo_env", "grid2x2.net.xml")
    runs = os.path.join(a.source, "results", "runs")
    for p in (net, runs):
        if not os.path.exists(p):
            sys.exit("missing source artefact: %s" % p)

    mirror = os.path.join(a.work, "site")
    if os.path.isdir(mirror):
        shutil.rmtree(mirror)
    os.makedirs(os.path.join(mirror, "results", "replays"), exist_ok=True)
    os.makedirs(os.path.join(mirror, "shared"), exist_ok=True)

    n = build_summary(runs, os.path.join(mirror, "results", "tables", "summary.csv"))
    print("summary.csv  %d cells from runs/" % n)
    safety = build_safety(runs, os.path.join(mirror, "results", "tables", "safety.json"))
    print("safety.json  %d cells, %d collisions" % (len(safety), sum(s["n_collisions"] for s in safety)))

    geo_src = os.path.join(a.work, "grid", "network_geometry.json")
    if not os.path.isfile(geo_src):
        sys.exit("missing %s (run replay_recorder.py geometry)" % geo_src)
    shutil.copyfile(geo_src, os.path.join(mirror, "shared", "network_geometry.json"))

    sides = net_tables(net)
    index_src = os.path.join(a.source, "results", "replays", "index.json")
    entries = []
    if os.path.isfile(index_src):
        with open(index_src, encoding="utf-8") as fh:
            idx = json.load(fh)
        for e in idx.get("entries", []):
            if (e.get("scenario"), e.get("arm")) not in REPLAY_CELLS:
                continue
            if e.get("seed") != SEED:
                continue
            rep_src = os.path.join(a.source, e["path"])
            if not os.path.isfile(rep_src):
                print("replay %-14s %-16s missing, skipped" % (e.get("arm"), e.get("scenario")))
                continue
            with gzip.open(rep_src, "rt", encoding="utf-8") as fh:
                rep = json.load(fh)
            hdr0 = rep.get("header", {})
            dt = int(hdr0.get("dt_s", 1) or 1)
            frames = hold_frames(rep.get("frames", []), dt)
            frames = normalise(frames, sides)
            rep["frames"] = frames
            hdr = rep.setdefault("header", {})
            hdr["net"] = "grid2x2"
            hdr["dt_s"] = 1
            if dt > 1:
                hdr["sampled_s"] = dt
            hdr["median_seed_of"] = TEST_SEEDS
            rel = "results/replays/%s/%s/%s/replay.json.gz" % (e["scenario"], e.get("seed", SEED), e["arm"])
            dst = os.path.join(mirror, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with gzip.open(dst, "wt", encoding="utf-8") as fh:
                json.dump(rep, fh)
            entries.append(dict(scenario=e["scenario"], arm=e["arm"], seed=e.get("seed", SEED),
                                variant="base", path=rel, median_seed_of=TEST_SEEDS))
            print("replay %-18s %-16s %4d frames" % (e["scenario"], e["arm"], len(frames)))

    with open(os.path.join(mirror, "results", "replays", "index.json"), "w", encoding="utf-8") as fh:
        json.dump(dict(version=1, entries=entries), fh, indent=2)

    cmd = [sys.executable, os.path.join(HERE, "build_site_data.py"),
           "--root", mirror, "--chunk-frames", str(a.chunk_frames)]
    print("$ " + " ".join(cmd))
    subprocess.run(cmd, cwd=WEB, check=True)


if __name__ == "__main__":
    main()