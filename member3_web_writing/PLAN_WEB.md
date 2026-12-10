# 03 Web dashboard & prototype - Member 3 (also written-submission lead)

## Principle: replay-first
The judged prototype must never fail. Default mode plays **pre-recorded** runs (`results/runs/.../replay.json.gz`); a static site can be hosted free (e.g. GitHub Pages) and linked from the submission. Live TraCI mode is optional (Could).

## Must-have
1. Split screen: left = A0 Fixed, right = A6 headline; same scenario + seed; synced by sim_time; play/pause, 1x/2x/5x, scenario select; run shown = **median seed** (stated on screen).
2. Roads from `shared/network_geometry.json` (M1 exports bounds, edge polylines, junction centres, lane counts). Vehicles: cars, buses (badge), ambulances (pulsing ring + corridor highlight during EVP). Colour-blind-safe palette; never encode state by red/green alone.
3. Signal indicators + countdown per junction; tier badge; EVP grant markers.
4. KPI cards: avg wait, person-wait, ambulance time-loss, CO2 g/veh-km, p95 wait, worst-approach wait; deltas vs A0; update 2-4 Hz; permanent "SIMULATION" label.
5. Charts: rolling wait/CO2; static ablation bar chart A0-A6 with CIs; training-curve tab.
6. **Operator console**: tier history, shield overrides, audit log ("t=812 J1 EVP grant amb_2 ETA 9 s"), manual "hold fixed plan" button (plays the recorded override variant) - covers the challenge's human-oversight/explainability point.
7. "Spawn ambulance" / "Inject camera fault" = choose among **pre-recorded variants** (4 entry points, 2 fault types), labelled "recorded variants of the same simulation".
8. Scalability tab: 2x2 vs 4x4 results.

## Rendering
Sim frames are 1 Hz: interpolate position/angle client-side at 60 FPS; canvas drawn in `requestAnimationFrame` from refs; UI cards throttled. Replay stores vehicles as compact arrays (gzip; target <10 MB/run). Test on a low-end laptop; record the demo at 1080p.

## Tech
Vite + vanilla TypeScript or Preact (React fine if canvas stays outside React state). No backend for replay. Optional FastAPI + WebSocket live mode: each simulation = labelled `traci` connection; same frame schema.

## Prototype extras (Could, after Gate 3)
ESP32 + 12 LEDs toy junction driven by the telemetry stream; YOLOv8n on a licence-clear traffic clip (CPU fps + small hand-labelled check; never claim field accuracy).

## Dates
Sat 28 Nov viewer loads A0 replay | Thu 3 Dec split-screen with A6 + KPIs | Mon 7 Dec all features + deployed page | Tue 8-Wed 9 Dec video cut | Thu 10 Dec freeze.

---

# Execution plan - second M2 handoff `handoff_grid2x2_replaysNEWWW` (10 Dec, FREEZE day)

## What arrived (analysed 10 Dec)
1. **35 replays** = 7 arms x 5 seeds (9000-9004): A0_fixed, A1_actuated, A2_maxpressure,
   A3_ppo, A4_fixed_evp, A5_maxpressure_evp, GreenWave_v2. Format v2, 3601 frames at 1 Hz
   (full hour), `header` + `frames` + `vehicle_ids`.
2. **`index.json`** - 35 entries, each with full per-seed metrics. Spot-checked identical to
   `results/handoff/benchmark_grid2x2_v2_per_seed.csv`.
3. **`benchmark_grid2x2_v2_{summary,per_seed}.csv`** - byte-identical to the copies already
   pinned in `results/handoff/`. No action.
4. **NEW unified benchmark** - `benchmark_grid2x2_unified_report.md` + summary/per_seed CSVs:
   merges Member 1's VAL 9000-9004 rerun (EVP ON/OFF pairs for GreenWave_v2, GreenWave_v1.1,
   pure_mp_2s, Fixed_42s) with the local 10-arm grid. Cross-harness parity proven
   (GW_v2 11.457312 vs 11.457 s, GW_v1.1 19.087970 vs 19.088 s, both <= 0.001 s).
   **Carries an honest scope note: VAL 9000-9004 is the dev/selection split, optimistic by
   construction; the blind split is the honest measurement. This note must travel with any
   number taken from these tables.**
5. **Charts** - 6 publication figures (PNG 300 dpi + SVG), incl. new `06_tail_latency_and_co2`
   and `03_ev_delay_and_evp_ablation`.
6. **Frames now carry `kpi` (person_wait_s, co2_g_per_veh_km, worst_approach_wait_s,
   amb_timeloss_s), `tier` and `evp`** - the fields the viewer wanted in RFC-era schema.

## Still missing after this handoff (tell M2 / M1)
- **A6_ppo_evp: zero replays** (also absent from the first zip) - the PPO+EVP arm stays a
  no-data pane.
- GreenWave_v1.1: only 9003, only in the OLD zip (`%TEMP%/m2_handoff/handoff_grid2x2_replays.zip`).
- pure_mp_2s / Fixed_42s: unified-table arms, no replays.
- All entries `variant: base` - no recorded amb_entry/fault/override variants, so the operator
  console buttons cannot be wired to real recordings yet.
- CSV columns person_wait_s / worst_approach_avg_wait_s / co2_g_per_veh_km still absent from the
  benchmark CSVs. Per-frame `kpi` are running values and differ from metrics.py finals
  (9004/GW_v2 last frame avg_wait 17.16 vs CSV 18.24), so **headline cards stay CSV-sourced**;
  frame kpi is only for live in-pane readouts.

## Payload reality (the binding constraint)
Converted to site frames at the 1800 s clip: all 35 cells = **136 MB** of chunks.
`dist` today = 76.8 MB, `DIST_CAP_MB` = 110. Publishing everything -> ~190 MB -> build aborts.

| option | published cells | chunks | dist | risk |
|---|---|---|---|---|
| **1. curated (recommended)** | hero pair A0_fixed+GreenWave_v2 x 5 seeds, every other arm at 9003, keep GW_v1.1 s9003 from old zip | ~61 MB | ~95 MB | none - no code change to renderer |
| 2. full 5x7 grid | all 35 + GW_v1.1 | 136 MB | ~170 MB | impossible at 1800 s |
| 2b. full grid, 900 s clip + integer quantisation | all 35 + GW_v1.1 | ~58 MB | ~91 MB | convert()+loader/renderer dequantise change on freeze day |

Optional extras for option 1 measured at build time against the cap: A4_fixed_evp s9004
(6.8 MB) and/or A3_ppo s9004 (5.9 MB) for a rush-hour EVP/PPO comparison; A1_actuated s9004
(14.6 MB) is the best "actuated collapse" visual but alone pushes dist to ~110 MB - leave it
out unless the build measures room.

## Execution steps (on GO)
1. **Provenance** - update `results/handoff/source.json` with a v2 block: what arrived, sha of
   the new index, that `benchmark_grid2x2_v2_*` are identical to the pinned copies, and that the
   old zip (with the only GreenWave_v1.1 replay) is still at `%TEMP%/m2_handoff/`.
   Pin `benchmark_grid2x2_unified_{report.md,summary.csv,per_seed.csv}` + new `index.json` into
   `results/handoff/` (same practice as handoff 1). Note: the report's upstream source
   `C:\Users\REACTOR\Downloads\val_rerun_scoreboard.md` is not on this machine - cite the
   unified CSV as `[src:...]`, ask M1/M2 to pin the scoreboard.
2. **Validate** - gzip integrity 35/35; index entries vs per_seed CSV (all 35);
   `shared/replay_index.schema.json` check (known mismatch: schema arm pattern `^A[0-7]_...`
   rejects `GreenWave_*` - stale schema, RFC in `shared/CHANGES.md`); frame-count/dt check.
3. **Merge the replay index** - `results/handoff/replays_index.json` = old 8 + new 28
   (dedupe the 7 overlapping cells after sha comparison; prefer new). This keeps GW_v1.1 9003
   reachable through the one documented index.
4. **Rebuild** - extend `build_site_data.py` with a priority-ordered `REPLAY_CELLS` publish
   list + size budget (trim lowest priority until under cap, print what was dropped).
   `numbers.js`/`geometry.js` unchanged (CSVs identical). Regenerate chunks + `replay_files.js`.
5. **Viewer upgrades (small, contained)** - default split-screen A0_fixed vs GreenWave_v2
   (the unified report's headline pair; A6 has no replay); restore a **CO2 card** sourced from
   the unified summary where an arm has a row (labelled, `n/a` never guessed); wire `tier` /
   `evp` frames to the tier badge + EVP corridor markers for GreenWave_v2 and the EVP arms
   (human-oversight story). Everything stays labelled SIMULATION + median-seed note.
6. **Charts for paper/video** - copy the 6 PNG/SVG pairs into
   `member3_web_writing/submission/figures/`; dashboard keeps its JS charts. Paper numbers cite
   `results/handoff/benchmark_grid2x2_unified_summary.csv` with the scope note attached.
7. **Verify** - build under cap; play every published cell from `file://` and via
   `python -m http.server`; scrub across chunk boundaries; A0 vs GW_v2 at each seed; honest
   no-data panes for A6_ppo_evp / unpublished cells; `align_check.py --as M3` clean;
   update `shared/status/M3.md`.

## Decision needed from you
- **Option 1 (curated, recommended) vs option 2b (full grid, 15 min window + quantisation).**
- Whether the three EVP-on-missing-KPI cards come back only where sourced (CO2 from unified
  summary; person-wait / worst-approach stay out until M2 adds the CSV columns).

## Execution log (10 Dec)
Executed with **option 1 (curated)** and the sourced-where-available card policy:
validation 35/35 PASS, merged index (36 entries) + provenance pinned, builder gained a
priority publish list + size budget (18 cells published, dist 104.6/110 MB, s9004 A1/A2/A3
trimmed and reported), default split A0_fixed vs GreenWave_v2, CO2 card from the unified
summary (308.3 g/veh-km with the dev-split note), charts in `submission/figures/`, smoke
passed over http (chunk scrub incl. boundary, 8-arm dropdown at 9003, clean console) and
`file://` compatibility re-verified statically (script-injected chunks, guarded fetch).
Open items stay in `shared/status/M3.md` and `results/handoff/source.json` (`still_missing`).
