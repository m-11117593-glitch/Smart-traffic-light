#!/usr/bin/env python3
"""Build the M3 dashboard offline data files from the M2 grid2x2 handoff.

Source of truth (pinned copies, see results/handoff/source.json):
  results/handoff/benchmark_grid2x2_v2_per_seed.csv   one row per seed+arm
  results/handoff/benchmark_grid2x2_v2_summary.csv   5-seed means
  results/handoff/replays_index.json                 replay index
  <handoff>/replays/grid2x2/<seed>/<arm>/replay.json.gz

Everything is written as plain classic JavaScript (no ES modules, no fetch)
so that dist/index.html keeps working when opened by double-click:

  numbers.js          window.M3.DATA
  geometry.js         window.M3.GEO
  replay_files.js     window.M3.REPLAY_FILES
  replay_<arm>__s<NNNN>_cNN.js   window.M3.ReplayChunks["s9004|A0_fixed"][NN]

Metric record: {id, kpi, label, arm, scenario, value, unit, ci, source, status}

Usage:
  python tools/build_site_data.py --handoff %TEMP%/m3_handoff_m2
"""
import argparse
import csv
import datetime
import glob
import gzip
import io
import json
import math
import os
import sys
import zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(WEB))
OUT = os.path.join(WEB, "dist", "assets", "data")
HANDOFF = os.path.join(ROOT, "results", "handoff")
REPLAY_MAX_S = 1800
DIST_CAP_MB = 110
DIST_MARGIN_MB = 3

SEEDS = [9000, 9001, 9002, 9003, 9004]
SEED_LABEL = {9000: "Light", 9001: "Light+", 9002: "Medium-",
              9003: "Medium", 9004: "Rush hour"}
MEAN = "mean"

# Published replay cells in priority order: the builder emits them until the
# size budget runs out and reports anything it dropped. Everything not listed
# keeps the honest "no data" pane - the KPI table covers all 35 cells anyway.
REPLAY_CELLS = (
    # hero pair across the whole stress ladder (the split-screen default)
    [(1, s, a) for s in SEEDS for a in ("A0_fixed", "GreenWave_v2")] +
    # every other arm at the median seed 9003 ("Medium")
    [(2, 9003, a) for a in ("A1_actuated", "A2_maxpressure", "A3_ppo",
                           "A4_fixed_evp", "A5_maxpressure_evp", "GreenWave_v1.1")] +
    # rush-hour EVP showcase, then the remaining rush-hour arms
    [(3, 9004, a) for a in ("A4_fixed_evp", "A5_maxpressure_evp")] +
    [(4, 9004, a) for a in ("A3_ppo", "A2_maxpressure")] +
    [(5, 9004, "A1_actuated")]
)

KPI = [
    ("avg_wait_s", "Avg wait", "s", 1),
    ("p95_wait_s", "p95 wait", "s", 1),
    ("amb_timeloss_mean_s", "EV delay", "s", 1),
    ("throughput_veh_h", "Throughput", "veh/h", 0),
    ("n_unfinished", "Unfinished trips", "veh", 0),
    # co2 is not in the benchmark CSVs; the value comes from the unified
    # summary (member1_val_rerun, EVP ON) via unified_co2_metrics() below.
    ("co2_g_per_veh_km", "CO2", "g/veh-km", 0),
]

ARM_LABEL = [
    ("A0_fixed", "Fixed-time"),
    ("A1_actuated", "Actuated"),
    ("A2_maxpressure", "MaxPressure"),
    ("A3_ppo", "PPO"),
    ("A4_fixed_evp", "Fixed-time + EVP"),
    ("A5_maxpressure_evp", "MaxPressure + EVP"),
    ("A6_ppo_evp", "PPO + EVP"),
    ("GreenWave_v1.1", "GreenWave v1.1"),
    ("GreenWave_v2", "GreenWave v2"),
]
ARMS = [a for a, _ in ARM_LABEL]
ARMLABEL = dict(ARM_LABEL)

CSV_COL = {"avg_wait_s": "avg_wait_s", "p95_wait_s": "p95_wait_s",
           "amb_timeloss_mean_s": "ev_delay_s", "throughput_veh_h": "throughput_veh_h",
           "n_unfinished": "n_unfinished",
           # absent from the benchmark CSVs -> kpi_value() returns None -> no metric
           "co2_g_per_veh_km": "co2_g_per_veh_km"}

SRC_UNIFIED = "results/handoff/benchmark_grid2x2_unified_summary.csv"


def unified_co2_metrics():
    """CO2 rows the benchmark CSVs do not have, straight from the unified
    summary (member1_val_rerun 5-seed means, EVP ON). Only arms that really
    have a row get one; everything else keeps its dash."""
    p = os.path.join(HANDOFF, "benchmark_grid2x2_unified_summary.csv")
    if not os.path.isfile(p):
        return []
    out = []
    with open(p, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            arm, val = row.get("arm"), fnum(row.get("co2_g_per_veh_km"))
            if arm not in ARMLABEL or val is None or row.get("evp_mode") != "ON":
                continue
            out.append(dict(
                id="mean:%s:co2_g_per_veh_km" % arm, kpi="co2_g_per_veh_km",
                label="CO2", arm=arm, arm_label=ARMLABEL[arm], scenario=MEAN,
                value=round(val, 1), unit="g/veh-km", ci=None,
                source=SRC_UNIFIED + " (" + (row.get("provenance_mean") or "") +
                       ", EVP ON; VAL 9000-9004 dev split, optimistic by construction)",
                status="live"))
    return out

JUNC_ARM = {"A0": "N", "A1": "N", "B0": "W", "B1": "N"}
SRC_CSV = "results/handoff/benchmark_grid2x2_v2_per_seed.csv"


def now_utc():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def js(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def write(name, text):
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return path


def fnum(s):
    """Empty, NaN or None all mean "no number"; never let one leak out."""
    if s is None:
        return None
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    if math.isnan(v) or math.isinf(v):
        return None
    return v


def load_rows():
    """(seed, arm) -> raw benchmark columns."""
    p = os.path.join(HANDOFF, "benchmark_grid2x2_v2_per_seed.csv")
    if not os.path.isfile(p):
        sys.exit("missing %s - copy the M2 handoff CSVs into results/handoff/" % p)
    out = {}
    with open(p, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                seed = int(row["seed"])
            except (KeyError, ValueError):
                continue
            arm = row.get("arm")
            if arm in ARMS and seed in SEEDS:
                out[(seed, arm)] = row
    return out


def mean_ci(vals):
    """95% CI of the mean, t = 2.776 for n = 5."""
    n = len(vals)
    if n < 2:
        return None
    m = sum(vals) / float(n)
    sd = math.sqrt(sum((v - m) ** 2 for v in vals) / (n - 1.0))
    half = 2.776 * sd / math.sqrt(n)
    return [round(m - half, 2), round(m + half, 2)]


def kpi_value(rows, seed, arm, key):
    """Missing, empty or NaN -> None. A real 0.0 stays 0.0."""
    row = rows.get((seed, arm))
    if not row:
        return None
    return fnum(row.get(CSV_COL[key]))


def build_numbers(rows):
    scenarios = [dict(id="s%d" % s, label="Seed %d - %s" % (s, SEED_LABEL[s])) for s in SEEDS]
    scenarios.append(dict(id=MEAN, label="5-seed mean"))
    metrics = []
    for scen in scenarios:
        for arm in ARMS:
            for key, label, unit, dec in KPI:
                if scen["id"] == MEAN:
                    vals = [kpi_value(rows, s, arm, key) for s in SEEDS]
                    vals = [v for v in vals if v is not None]
                    if not vals:
                        continue
                    val = round(sum(vals) / float(len(vals)), dec)
                    ci = mean_ci(vals)
                else:
                    val = kpi_value(rows, int(scen["id"][1:]), arm, key)
                    if val is None:
                        continue
                    val = round(val, dec)
                    ci = None
                metrics.append(dict(
                    id="%s:%s:%s" % (scen["id"], arm, key),
                    kpi=key, label=label, arm=arm, arm_label=ARMLABEL[arm],
                    scenario=scen["id"], value=val, unit=unit, ci=ci,
                    source=SRC_CSV, status="live",
                ))

    metrics.extend(unified_co2_metrics())
    index = {(m["scenario"], m["arm"], m["kpi"]): m for m in metrics}
    deltas = []
    for scen in scenarios:
        for arm in [a for a in ARMS if a != "A0_fixed"]:
            for key in (k for k, _, _, _ in KPI):
                a = index.get((scen["id"], "A0_fixed", key))
                b = index.get((scen["id"], arm, key))
                if not a or not b or not a["value"]:
                    continue
                pct = 100.0 * (b["value"] - a["value"]) / a["value"]
                deltas.append(dict(
                    id="d:%s:%s:%s" % (scen["id"], arm, key), kpi=key,
                    scenario=scen["id"], arm=arm, base="A0_fixed",
                    value_pct=round(pct, 1), source=SRC_CSV, status="live",
                ))

    return dict(
        generated_utc=now_utc(),
        label="SIMULATION",
        arms=[dict(id=a, label=l) for a, l in ARM_LABEL],
        scenarios=scenarios,
        kpis=[dict(id=k, label=l, unit=u) for k, l, u, _ in KPI],
        metrics=metrics,
        deltas=deltas,
        safety=build_safety(rows, scenarios),
        sources=[SRC_CSV, SRC_UNIFIED],
    )


def build_safety(rows, scenarios):
    """Collision counts per scenario and arm. Reported, never zeroed."""
    out = []
    for scen in scenarios:
        for arm in ARMS:
            if scen["id"] == MEAN:
                got = [rows.get((s, arm)) or {} for s in SEEDS]
                if not any(got):
                    continue

                def av(k):
                    vs = [fnum(g.get(k)) for g in got]
                    vs = [v for v in vs if v is not None]
                    return round(sum(vs) / len(vs), 1) if vs else None

                out.append(dict(scenario=MEAN, arm=arm,
                                n_collisions=av("collisions_total"),
                                n_avoidable=av("collisions_avoidable"),
                                n_physics=av("collisions_physics"),
                                n_touch=av("collisions_touch"),
                                i2=av("I2_viol"), i4=av("I4_viol"),
                                i6=av("I6_viol"), i8=av("I8_viol")))
            else:
                row = rows.get((int(scen["id"][1:]), arm))
                if not row:
                    continue
                out.append(dict(scenario=scen["id"], arm=arm,
                                n_collisions=fnum(row.get("collisions_total")),
                                n_avoidable=fnum(row.get("collisions_avoidable")),
                                n_physics=fnum(row.get("collisions_physics")),
                                n_touch=fnum(row.get("collisions_touch")),
                                i2=fnum(row.get("I2_viol")), i4=fnum(row.get("I4_viol")),
                                i6=fnum(row.get("I6_viol")), i8=fnum(row.get("I8_viol"))))
    return out


NET_XML = os.path.join(WEB, "data", "grid2x2.net.xml")   # byte-identical to M1's net


def geometry_from_net(net_path):
    """Same shape M1 exports to shared/network_geometry.json, read off the net."""
    root = ET.parse(net_path).getroot()
    junc = {}
    for j in root.findall("junction"):
        jid = j.get("id", "")
        if jid.startswith(":") or j.get("type") == "internal":
            continue
        junc[jid] = [round(float(j.get("x")), 1), round(float(j.get("y")), 1)]
    edges = {}
    for e in root.findall("edge"):
        eid = e.get("id", "")
        if eid.startswith(":") or e.get("function") == "internal":
            continue
        lanes = e.findall("lane")
        shape = lanes[0].get("shape") if lanes else ""
        pts = [[round(float(c), 1) for c in p.split(",")]
               for p in (shape or "").split()]
        edges[eid] = dict(shape=pts, lanes=len(lanes))
    xs = [v[0] for v in junc.values()]
    ys = [v[1] for v in junc.values()]
    for e in edges.values():
        xs += [p[0] for p in e["shape"]]
        ys += [p[1] for p in e["shape"]]
    return dict(net="grid2x2", status="live",
                bounds=[min(xs), min(ys), max(xs), max(ys)],
                junctions=junc, edges=edges)


def load_real_geometry():
    p = os.path.join(ROOT, "shared", "network_geometry.json")
    if os.path.isfile(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    if os.path.isfile(NET_XML):
        return geometry_from_net(NET_XML)
    sys.exit("no network geometry: need shared/network_geometry.json or %s" % NET_XML)


def phase_durations(net_path):
    """phase index -> duration, per junction, straight out of the network."""
    out = {}
    tree = ET.parse(net_path)
    for tl in tree.getroot().findall("tlLogic"):
        out[tl.get("id")] = [float(p.get("duration")) for p in tl.findall("phase")]
    return out


def clear_replays():
    """Drop stale chunks, otherwise a removed arm keeps playing forever."""
    n = 0
    for p in glob.glob(os.path.join(OUT, "replay_*_c[0-9][0-9].js")):
        os.remove(p)
        n += 1
    return n


def convert(rep, durs):
    """M2 replay -> site frames, clipped at REPLAY_MAX_S with real timestamps."""
    frames = []
    for fr in rep.get("frames", []):
        t = int(round(float(fr.get("t", 0))))
        if t < 1 or t > REPLAY_MAX_S:
            continue
        tls = {}
        for j, st in (fr.get("tls") or {}).items():
            ph = int(st.get("phase", 0))
            seq = durs.get(j) or []
            dur = seq[ph] if 0 <= ph < len(seq) else 45.0
            rem = dur - float(st.get("t_in_phase", 0.0))
            tls[j] = dict(state=st.get("state", ""), phase=ph,
                          t_in_phase=round(float(st.get("t_in_phase", 0.0)), 1),
                          arm=JUNC_ARM.get(j, "N"),
                          remaining=max(0, int(round(rem))))
        veh = [[int(v[0]), int(v[1]), round(float(v[2]), 1), round(float(v[3]), 1),
                round(float(v[4]), 1), round(float(v[5]), 1)] for v in (fr.get("veh") or [])]
        fr2 = dict(t=t, tls=tls, veh=veh, kpi=fr.get("kpi") or {})
        # only pay for tier/evp bytes when a recording actually has them
        if fr.get("tier"):
            fr2["tier"] = fr["tier"]
        if fr.get("evp"):
            fr2["evp"] = fr["evp"]
        frames.append(fr2)
    return frames


def load_handoff_replays(roots):
    """Every replay the merged index points at, resolved against the handoff
    roots (folders or zips, searched in order). Zip 1 and zip 2 overlap, so the
    merged index in results/handoff/ is the single source of truth for cells."""
    idx = os.path.join(HANDOFF, "replays_index.json")
    if not os.path.isfile(idx):
        sys.exit("missing %s" % idx)
    with open(idx, encoding="utf-8") as f:
        data = json.load(f)
    zips = []
    for r in roots:
        if r.lower().endswith(".zip") and os.path.isfile(r):
            zips.append((r, zipfile.ZipFile(r)))
    out = []
    for e in data.get("entries", []):
        arm, seed = e.get("arm"), e.get("seed")
        if arm not in ARMS or seed not in SEEDS:
            continue
        rel = e["path"].replace("/", os.sep)
        hit = None
        for r in roots:
            p = os.path.join(r, rel)
            if os.path.isdir(r) and os.path.isfile(p):
                hit = ("file", p)
                break
        if hit is None:
            for _, zf in zips:
                try:
                    zf.getinfo(e["path"])
                    hit = ("zip", (zf, e["path"]))
                    break
                except KeyError:
                    continue
        if hit is None:
            print("  missing replay %s - skipped" % e["path"])
            continue
        out.append((seed, arm, hit))
    return out


def read_replay(hit):
    kind, ref = hit
    if kind == "file":
        with gzip.open(ref, "rt", encoding="utf-8") as f:
            return json.load(f)
    zf, member = ref
    with zf.open(member) as raw:
        with gzip.GzipFile(fileobj=raw) as gz:
            return json.load(io.TextIOWrapper(gz, encoding="utf-8"))


def emit_replays(roots, chunk_frames):
    stale = clear_replays()
    durs = phase_durations(NET_XML) if os.path.isfile(NET_XML) else {}
    avail = {(seed, arm): hit for seed, arm, hit in load_handoff_replays(roots)}
    budget = int((DIST_CAP_MB - DIST_MARGIN_MB - dist_mb()) * 1024 * 1024)
    meta = {}
    total = 0
    used = 0
    dropped = []
    for prio, seed, arm in REPLAY_CELLS:
        hit = avail.get((seed, arm))
        if hit is None:
            dropped.append("s%d|%s (no replay in the handoffs)" % (seed, arm))
            continue
        frames = convert(read_replay(hit), durs)
        if not frames:
            dropped.append("s%d|%s (no frames)" % (seed, arm))
            continue
        scen = "s%d" % seed
        key = scen + "|" + arm
        slug = arm + "__" + scen
        nchunks = max(1, math.ceil(len(frames) / float(chunk_frames)))
        # serialise the whole cell first so a run can never end up half published
        parts = []
        for ci in range(nchunks):
            part = frames[ci * chunk_frames:(ci + 1) * chunk_frames]
            body = "(function(){var M=window.M3=window.M3||{};"
            body += "var C=M.ReplayChunks=M.ReplayChunks||{};"
            body += "C[%s]=C[%s]||{};C[%s][%d]=%s;" % (js(key), js(key), js(key), ci, js(part))
            body += "if(M.chunkReady){M.chunkReady(%s,%d);}})();\n" % (js(key), ci)
            parts.append(("replay_%s_c%02d.js" % (slug, ci), body))
        nbytes = sum(len(b) for _, b in parts)
        if used + nbytes > budget:
            dropped.append("s%d|%s (%.1f MB, size budget)" % (seed, arm, nbytes / 1048576.0))
            continue
        for name, body in parts:
            write(name, body)
        used += nbytes
        total += len(parts)
        meta[key] = dict(arm=arm, scenario=scen, slug=slug, seed=seed,
                         chunk_frames=chunk_frames, chunks=nchunks, frames=len(frames),
                         start=frames[0]["t"], end=frames[-1]["t"], dt_s=1,
                         status="live", label="SIMULATION",
                         source="M2 handoff, grid2x2, full-hour replay clipped at %d s" % REPLAY_MAX_S)
    if stale:
        print("removed %d stale replay chunk files" % stale)
    for d in dropped:
        print("  not published: %s" % d)
    print("replay budget %.1f MB, used %.1f MB" % (budget / 1048576.0, used / 1048576.0))
    obj = dict(version=1, label="SIMULATION", arms=meta)
    write("replay_files.js", "window.M3=window.M3||{};window.M3.REPLAY_FILES=%s;\n" % js(obj))
    return meta, total


def dist_mb():
    total = 0
    for dirpath, _, files in os.walk(os.path.dirname(os.path.dirname(OUT))):
        for f in files:
            total += os.path.getsize(os.path.join(dirpath, f))
    return total / (1024.0 * 1024.0)


def main():
    global OUT, ROOT, HANDOFF
    ap = argparse.ArgumentParser()
    ap.add_argument("--handoff", action="append", default=None,
                    help="folder or zip holding the M2 replays (repeatable, searched in order); "
                         "default: handoff_grid2x2_replaysNEWWW + the two known TEMP drops")
    ap.add_argument("--chunk-frames", type=int, default=300)
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--root", default=ROOT, help="project root holding results/ and shared/")
    a = ap.parse_args()
    OUT = a.out
    ROOT = os.path.abspath(a.root)
    HANDOFF = os.path.join(ROOT, "results", "handoff")
    os.makedirs(OUT, exist_ok=True)

    rows = load_rows()
    data = build_numbers(rows)
    geo = load_real_geometry()
    roots = a.handoff or [r for r in (
        os.path.join(ROOT, "handoff_grid2x2_replaysNEWWW"),
        os.path.join(os.environ.get("TEMP", "/tmp"), "m3_handoff_m2"),
        os.path.join(os.environ.get("TEMP", "/tmp"), "m2_handoff",
                     "handoff_grid2x2_replays.zip"),
    ) if os.path.exists(r)]
    print("handoff roots: %s" % roots)
    write("numbers.js", "window.M3=window.M3||{};window.M3.DATA=%s;\n" % js(data))
    write("geometry.js", "window.M3=window.M3||{};window.M3.GEO=%s;\n" % js(geo))
    meta, nchunks = emit_replays(roots, a.chunk_frames)

    size = dist_mb()
    print("numbers.js   %d metrics, %d deltas, %d safety rows" %
          (len(data["metrics"]), len(data["deltas"]), len(data["safety"])))
    print("geometry.js  %s, %d edges" % (geo.get("net"), len(geo.get("edges", {}))))
    for key in sorted(meta):
        m = meta[key]
        print("replay %-26s %4d frames (%s-%s s) -> %2d chunks" %
              (key, m["frames"], m["start"], m["end"], m["chunks"]))
    print("wrote %d chunk files to %s" % (nchunks, OUT))
    try:
        if HERE not in sys.path:
            sys.path.insert(0, HERE)
        import build_sensor_data
        build_sensor_data.build(out_dir=os.path.dirname(os.path.dirname(OUT)))
    except Exception as exc:                      # never block the dashboard build
        print("sensor: skipped (%s)" % exc)
    if size > DIST_CAP_MB:
        sys.exit("dist is %.1f MB, over the %d MB cap" % (size, DIST_CAP_MB))
    print("dist         %.1f MB (cap %d MB)" % (size, DIST_CAP_MB))


if __name__ == "__main__":
    main()
