# GreenWave Edge

**A retrofit adaptive signal controller with a deterministic safety shield, ambulance priority, graceful fallback, and a replay-first demo.**

[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](#)
[![SUMO 1.28](https://img.shields.io/badge/SUMO-1.28-006699)](#)
[![Static dashboard](https://img.shields.io/badge/frontend-zero--build-111827)](#)
[![Simulation only](https://img.shields.io/badge/status-simulation-orange)](#)

> **One-line pitch:** GreenWave Edge retrofits the traffic signals a city already owns with adaptive timing, a safety-checked ambulance priority mode, and a graceful fallback when sensors fail — without new roads, new poles, or a cloud connection.

> **What this repository is.** The M3 web/writing build of the WFEO 2027 Challenge 3 project: a working SUMO benchmark harness, a static replay dashboard, and an in-browser camera demo. `member1_sim_shield/shield/` and `member2_rl/rl_engine/` are interface placeholders in this snapshot; their evaluated runs are recorded in `results/handoff/`. Every traffic number below is from simulation, not a field trial.

---

## 1. Project Title & One-Line Pitch

**GreenWave Edge — Smart Traffic Light** is a low-cost retrofit layer for existing intersections. It adds adaptive phase selection, a deterministic safety envelope, emergency-vehicle priority, sensor-failure fallback, and a dashboard that makes every comparison replayable.

The product is deliberately not a new traffic cabinet, a new road, or a cloud-only service. The controller is designed to run on a small edge box; the dashboard is a static site that can be served from a folder.

---

## 2. The Problem

Fixed-time signals run the same plan whether a corridor is empty, a bus is queueing, or an ambulance is approaching. That wastes capacity, starves side streets, and makes emergency response unpredictable. The usual "smart city" answer — replace the cabinet, add sensors everywhere, stream video to the cloud — is expensive and introduces new failure modes.

Existing approaches fall short because:

- **Retrofit cost is ignored.** Many adaptive-signal projects assume new detectors, controllers, connectivity, and a long procurement cycle.
- **Safety is an afterthought.** Learned controllers are often judged on average delay, not on whether they can issue an unsafe phase or hold a green too long.
- **Degradation is missing.** A controller that needs every sensor to be healthy is not deployable when a camera gets dirty or a link drops.
- **Comparisons are weak.** One seed, a badly tuned baseline, and dropped failed runs can make any controller look good.

GreenWave Edge is built around four constraints: **retrofit first, safety as code, fallback by default, and evidence a judge can replay.**

---

## 3. Our Solution & Key Features

The controller proposes a phase; a deterministic shield checks it against timing and conflict rules; the cabinet executes only the checked phase. When sensing degrades, the controller drops from the learned policy to MaxPressure, then to a fixed plan instead of guessing.

- **Retrofit-first control** — uses the intersection a city already has, so the value comes from software and timing, not new roads.
- **Safety shield** — checks yellow timing, minimum/maximum green, conflicting movements, and the EVP envelope before a phase is allowed out. The rules are specified in [`docs/06_CONTROLLER_SPEC.md`](docs/06_CONTROLLER_SPEC.md).
- **ETA-based ambulance priority** — an EVP request is triggered by time-to-stopline and queue clearance, not a fixed radius. Grants are capped per junction per hour and logged for audit.
- **Graceful fallback** — `T0_PPO → T1_MAXPRESSURE → T2_FIXED` keeps the junction operating when sensors flatline, the policy emits an invalid action, or the controller heartbeat is lost.
- **Fairness-aware KPIs** — person-weighted wait (bus 30, car 1.5, ambulance 3), p95 and worst-approach wait, unfinished trips, and CO2 per vehicle-km. The point is to avoid optimizing only the average car.
- **Reproducible benchmark** — the same route file and SUMO seed for every arm, an enforced seed split, unfinished trips counted, and provenance hashes written into every KPI file.
- **Replay-first dashboard** — a static site with split-screen arm comparison, chunked 1 Hz replays, KPI cards, and an ablation chart. It is the judged prototype because it has no live backend to fail.
- **On-device camera perception** — a YOLO26s/VEHICLES-4 model runs in the browser through ONNX Runtime Web; images stay local by default.

**Snapshot note:** the SUMO harness, dashboard, camera demo, and benchmark handoff are present and runnable. The shield and RL runtime folders are placeholders; their interfaces are in [`shared/INTERFACES.md`](shared/INTERFACES.md), and their evaluated runs are in [`results/handoff/`](results/handoff/).

---

## 4. Demo & Visuals

### Add your links

| Item | Status | Where to put it |
|---|---|---|
| **Live demo** | _add before submission_ | Deploy `member3_web_writing/web_dashboard/dist/` to any static host, then paste the URL here. |
| **Video walkthrough** | _add before submission_ | 5-minute MP4 or YouTube link. |
| **Dashboard screenshot** | _add_ | `./assets/dashboard.png` |
| **Replay GIF** | _add_ | `./assets/replay.gif` |

```markdown
<!-- Create ./assets/ and drop the files in, then uncomment:
[Live demo](https://your-demo-url.example) · [Video walkthrough](https://youtu.be/XXXXXXXX)

![App Screenshot](./assets/dashboard.png)
![Replay GIF](./assets/replay.gif)
-->
```

### Run the website

From the repository root:

```bash
python -m http.server 8765 --bind 127.0.0.1 --directory member3_web_writing/web_dashboard/dist
```

Open **http://127.0.0.1:8765/**. The site is already built; no npm, bundler, or API key is needed.

### How to navigate the website

The site has three pages, linked by the top navigation and by hash routes:

| Page | Route | What it is for |
|---|---|---|
| **Overview** | `#landing` | The headline result, the Sense → Shield → Signal pipeline, and what the project is / is not. |
| **Algorithm** | `#algorithm` | Split-screen replay of two controllers on the same route and seed, plus KPI cards and an ablation chart. |
| **Sensor** | `#sensor` | A YOLO26s/VEHICLES-4 ONNX detector running in the browser on sample traffic frames. |

**Top bar.** The seed picker changes the selected run for the Overview and Algorithm pages (`9000–9004`, plus a 5-seed mean). The theme toggle switches light/dark. The **SIMULATION** badge is always present; every traffic number is a SUMO result.

#### Overview (`#landing`)

- Three headline cards compare **GreenWave v2 vs A0 fixed-time** for the selected seed: average wait, ambulance time saved, and p95 wait. If a seed has no emergency vehicle, the ambulance card says so instead of inventing a number.
- The **pipeline** is interactive: click Sense, Shield, or Signal (or focus and press Enter/Space) to read what each stage does.
- The **What it is / What it is not** panels state the scope plainly, including "simulated only" and "no cloud dependency".

#### Algorithm (`#algorithm`)

1. Pick a seed in the top bar.
2. Pick the **left** and **right** arms. Only arms with a recorded replay are offered; choosing the arm already on the other side swaps the panes.
3. Press **Play**; use **1× / 2× / 5× / 20×**, drag the scrubber, or hover a vehicle to see its speed and state.
4. The signal head is a bar: the lit side with a dot is the approach holding green, and the number beside it is seconds until the light changes.
5. The KPI cards below always compare **GreenWave v2 vs A0** for the selected seed, even if the replay panes show two other arms. The collision card and safety line report recorded collisions rather than hiding them.
6. The **ablation chart** shows average wait by arm with 95% CI whiskers.

With the 5-seed mean selected, the replay uses seed 9004 for motion while the KPI cards show the mean. If a seed has no recorded replay, the page says so and asks you to pick one of the exported seeds. Only 18 of the 35 handoff cells are published to stay under the 110 MB static-site budget; the underlying KPI data still covers every dashboard arm and seed, with dashes where a metric is absent.

#### Sensor (`#sensor`)

1. Pick a frame from the tray, drag an image onto the scanner, or click **Upload photo**.
2. Use the class chips to filter **car / motorcycle / truck / emergency**, and toggle **Boxes** and **Confidence**.
3. **Re-analyse** runs a fresh forward pass. The model downloads on first use (~19 MB) and then runs locally through ONNX Runtime Web.
4. The live model needs `http://` or `https://`. Opening `index.html` directly from `file://` falls back to a canvas preview and labels it `browser preview`.
5. The three included frames are **Gemini-generated sample images**, not field data. They exercise the detector; they do not establish field accuracy.

Direct links work, for example `http://127.0.0.1:8765/#algorithm` or `http://127.0.0.1:8765/#sensor`.

### Headline result

5-seed mean, grid2x2, seeds **9000–9004**, SUMO 1.28.0. Main source: [`results/handoff/benchmark_grid2x2_v2_per_seed.csv`](results/handoff/benchmark_grid2x2_v2_per_seed.csv).

| Metric | GreenWave v2 | A0 fixed-time | Delta |
|---|---:|---:|---:|
| Average wait | **11.5 s** | 32.0 s | **−64.1%** |
| p95 wait | **32.6 s** | 86.6 s | **−62.4%** |
| EV delay (`ev_delay_s`) | **3.9 s** | 32.5 s | **−88.0%** |
| Throughput | 1,874 veh/h | 1,868 veh/h | +0.3% (a tie) |
| Unfinished trips | 0 | 0 | — |
| Collisions | **0** | 0.4/run | — |
| CO2* | 308.3 g/veh-km | not reported | — |

\* CO2 comes from the unified summary (`member1_val_rerun`, EVP ON), not the per-seed CSV; A0 has no CO2 row there.

**Scope note.** Seeds 9000–9004 are the public validation/selection split. They were used during development, so these numbers are optimistic by construction; they are not evidence of generalization. The blind test seeds `100000–100009` are reserved and are not present in this snapshot. `pure_mp_2s` is slightly better on mean wait (11.27 s vs 11.46 s); GreenWave v2 wins the tail (p95 32.6 s vs 35.8 s). Throughput is a tie and is not claimed as a benefit.

![Average wait by arm](member3_web_writing/submission/figures/01_wait_time_comparison.png)

*Five-seed mean wait across the unified arms.*

![Safety vs efficiency](member3_web_writing/submission/figures/02_safety_vs_efficiency_pareto.png)

*Mean wait versus recorded safety violations (5-seed sum). Both GreenWave arms record zero violations in the handoff; several baseline and PPO arms do not.*

---

## 5. System Architecture & Tech Stack

There is **no backend and no database at runtime**. Python tools build deterministic artifacts; the browser reads them as plain scripts. That is why the demo can run from a folder, a static host, or a USB stick.

```mermaid
flowchart LR
  NET["SUMO network\n+ seeded demand"] --> RUN["run_baseline.py\nfixed | actuated | MaxPressure"]
  POL["Recorded policy/shield runs\nA3, A6, GreenWave"] -.-> HAND
  RUN --> MET["metrics.py\nsingle KPI source"]
  MET --> HAND["results/handoff\nCSV + replay.json.gz"]
  HAND --> BUILD["build_site_data.py\nnumbers.js + geometry.js\nchunked replays"]
  BUILD --> DIST["static dist/"]
  DIST --> WEB["Browser\nOverview / Algorithm / Sensor"]
  MODEL["YOLO26s FP16 ONNX\nonnxruntime-web"] --> WEB
```

Solid arrows are code paths in this repository; the dashed path is the recorded handoff. The shield/RL runtime is specified in `docs/06_CONTROLLER_SPEC.md` but is not implemented in this snapshot.

| Layer | Technology | Why |
|---|---|---|
| Simulation | **SUMO 1.28.x**, `netgenerate`, TraCI | Deterministic, headless, reproducible; no hardware needed to test safety rules. |
| Evaluation | **Python 3.11+**, stdlib XML/CSV/JSON, NumPy, pandas, PyYAML, pytest, jsonschema | Small inspectable scripts; one KPI source; artifacts stay diffable. |
| Dashboard | **HTML5, CSS, vanilla JavaScript**, Canvas 2D | Zero build step, no npm, no CDN; works from a folder. |
| Motion/3D | **Three.js r147**, **GSAP 3.12.5** | Classic UMD scripts that preserve `file://` loading. |
| Perception | **YOLO26s/VEHICLES-4**, FP16 ONNX, **onnxruntime-web 1.31.1** | Runs locally in WASM; no cloud inference; ~19 MB model. |
| Storage | Flat files: XML, JSON, gzip, CSV, generated JS | No database process; every input and output is inspectable. |
| Tooling | Git, GNU Make, Python `http.server` | Reproducible commands and a local static server; no Node.js. |

There are no HTTP API routes. Navigation is hash-based (`#landing`, `#algorithm`, `#sensor`). The only optional network hook is `window.M3.INFERENCE_ENDPOINT`, which is unset; no server is included.

---

## 6. How It Works

1. **Build the network.** [`make_net.sh`](member1_sim_shield/sumo_env/make_net.sh) calls `netgenerate` for a 2×2 grid (250 m spacing, two 3.2 m lanes per direction, 90 s cycle), an actuated variant, and a 4×4 grid for the planned scalability test.

2. **Generate demand.** [`demand_gen.py`](member1_sim_shield/sumo_env/demand_gen.py) builds a route file from `(scenario, seed)`. Scenarios are `normal_peak`, `tidal_surge`, `multi_emergency`, `oversat`, and `ood_heavy_turns`; buses are 2.5% of passenger flow and ambulances are explicit trips. The split guard rejects a seed outside train `0–8999`, validation `9000–9004`, or test `100000–100009`.

3. **Run a controller.** [`run_baseline.py`](member1_sim_shield/sumo_env/run_baseline.py) starts SUMO through TraCI and runs fixed-time, SUMO actuated, or MaxPressure. It uses a 3 s yellow, 10 s minimum green, 60 s maximum green, 5 s decision ticks, no teleporting, and writes unfinished trips. The recorded PPO/GreenWave arms come from the handoff; their runtime is specified in [`docs/06_CONTROLLER_SPEC.md`](docs/06_CONTROLLER_SPEC.md).

4. **Measure.** [`metrics.py`](member1_sim_shield/sumo_env/metrics.py) is the only KPI implementation. It measures vehicles that depart in `[300, 3300]` s, follows each to the end, and reports average/person/p95/worst-approach wait, ambulance time loss, throughput, CO2 per vehicle-km, and unfinished trips. Occupancy assumptions are bus 30, car 1.5, ambulance 3.

5. **Build the demo data.** [`build_site_data.py`](member3_web_writing/web_dashboard/tools/build_site_data.py) reads the pinned CSVs and replays, writes `numbers.js` (272 metrics, 168 deltas, 54 safety rows), `geometry.js`, and 300-frame replay chunks. The current build publishes 18 cells, 108 chunks, and 32,400 frames; the whole `dist/` is 104.6 MB, under the 110 MB cap.

6. **Render in the browser.** [`app.js`](member3_web_writing/web_dashboard/dist/assets/app.js) is a hash router. [`viewer.js`](member3_web_writing/web_dashboard/dist/assets/replay/viewer.js) keeps two arms in sync and supports 1×–20× playback; [`renderer.js`](member3_web_writing/web_dashboard/dist/assets/replay/renderer.js) draws the real grid geometry and interpolates 1 Hz frames at 60 fps. [`client_detector.js`](member3_web_writing/web_dashboard/dist/assets/sensor/client_detector.js) runs the ONNX model, or a labelled canvas fallback on `file://`.

---

## 7. Project Structure

```text
.
├── README.md
├── Makefile                         # net / demand / baseline / tables / test / align
├── requirements.txt                 # SUMO, TraCI, NumPy, pandas, PyYAML, pytest, jsonschema
├── configs/params.yaml              # timings, seeds, sensing, EVP, tier thresholds
├── docs/
│   ├── 00_MAIN_PLAN.md
│   ├── 05_EVAL_PROTOCOL.md
│   ├── 06_CONTROLLER_SPEC.md
│   └── 07_SCHEDULE_RISKS.md
├── shared/
│   ├── INTERFACES.md                # handoff contracts
│   ├── contracts.yaml
│   ├── telemetry_schema.json        # replay.json.gz schema
│   ├── network_geometry.schema.json
│   ├── replay_index.schema.json
│   └── provenance.py                # params_sha() + git_hash()
├── member1_sim_shield/
│   ├── sumo_env/
│   │   ├── make_net.sh
│   │   ├── demand_gen.py
│   │   ├── run_baseline.py
│   │   ├── metrics.py
│   │   ├── make_tables.py
│   │   └── vtypes.add.xml
│   ├── shield/                      # interface placeholder in this snapshot
│   └── tests/
├── member2_rl/
│   ├── rl_engine/                   # interface placeholder in this snapshot
│   └── tests/
├── member3_web_writing/
│   ├── web_dashboard/
│   │   ├── dist/                    # deployable static site
│   │   ├── data/grid2x2.net.xml
│   │   ├── sample_frames/           # three AI-generated demo frames
│   │   └── tools/
│   │       ├── build_site_data.py
│   │       ├── build_sensor_data.py
│   │       └── build_browser_model.py
│   └── submission/figures/          # result charts
├── results/
│   ├── handoff/                     # pinned CSVs, replay index, source.json
│   ├── runs/                        # generated SUMO runs
│   └── tables/                      # generated summary tables
└── handoff_grid2x2_replaysNEWWW/    # raw replay handoff (optional)
```

---

## 8. Getting Started (Local Setup)

### Prerequisites

| Requirement | Version / notes |
|---|---|
| Python | **3.11+**; no exact patch version is pinned. |
| SUMO | **1.28.x**, with `sumo`, `netgenerate`, `traci`, and `sumolib`. |
| Browser | Modern Chrome/Edge/Firefox with WebAssembly. |
| GNU Make + bash | Only for the SUMO pipeline; on Windows use WSL or Git Bash. |
| Node.js / npm | **Not required.** |
| API keys / database | **None.** There is no `.env`, no database, and no cloud service. |

### Install

```bash
git clone https://github.com/m-11117593-glitch/Smart-traffic-light.git
cd Smart-traffic-light

python -m venv .venv
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1
# Linux / macOS:
source .venv/bin/activate

python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Check SUMO:

```bash
sumo --version
python -c "import traci, sumolib; print('SUMO bindings OK')"
```

### Environment variables

There is no `.env.example`. The code reads these variables directly:

| Variable | Required? | Used by | Purpose |
|---|---|---|---|
| `SUMO_HOME` | Recommended; the Makefile derives it when possible | Makefile, TraCI/sumolib | SUMO installation root; the Makefile adds `$SUMO_HOME/tools` to `PYTHONPATH`. |
| `PYTHONPATH` | Needed for manual Python runs; the Makefile sets it | `run_baseline.py` / imports | Include `shared/`, `member1_sim_shield/`, `member2_rl/`, and `$SUMO_HOME/tools`. |
| `CAMERA_ML_DIR` | Optional | Sensor/model builders | A CAMERA_ML checkout containing `best.onnx`. |
| `TEMP` / `TMPDIR` | Optional | Build tools | Temp root for the default handoff/model lookup. |

No API key is needed. By default, no camera image leaves the browser.

### Run the dashboard

```bash
python -m http.server 8765 --bind 127.0.0.1 --directory member3_web_writing/web_dashboard/dist
```

Open **http://127.0.0.1:8765/**. Direct routes: `#landing`, `#algorithm`, `#sensor`.

### Run the SUMO benchmark (optional)

```bash
make net          # generate 2x2, actuated 2x2, 4x4
make demand       # 4 scenarios x 10 test seeds
make baseline     # A0/A1/A2 for each scenario+seed
make tables       # results/tables/summary.{csv,md}
```

This is 120 runs by default (`JOBS=4`) and takes several minutes. `make baseline` depends on `make demand`. The Makefile assumes a POSIX shell and `python3`; on Windows use WSL/Git Bash.

### Rebuild the dashboard data (optional)

```bash
python member3_web_writing/web_dashboard/tools/build_site_data.py \
  --handoff handoff_grid2x2_replaysNEWWW
```

This reads the CSVs and replay index in `results/handoff/`, the raw replays, and `web_dashboard/data/grid2x2.net.xml`. Without the raw handoff folder it still writes the metrics/geometry, but publishes no replay chunks.

### Common fixes

| Symptom | Fix |
|---|---|
| `sumo: command not found` | Add SUMO's `bin/` to `PATH`, or set `SUMO_HOME`. |
| `ModuleNotFoundError: traci` | Activate the virtualenv and reinstall `requirements.txt`. |
| Sensor page says `browser preview` | Serve over HTTP; `file://` blocks the ONNX wasm and weights. |
| `No recorded replay for this seed` | Only seeds 9000–9004 were exported; pick one in the top bar. |
| `make: command not found` on Windows | Use WSL/Git Bash, or run the Python commands directly. |

---

## 9. Challenges & Technical Decisions

**1. A useful demo under a 110 MB budget.** The handoff has 35 replay cells; publishing all of them would blow the static-host budget. The build selects 18 priority cells, splits each into 300-frame chunks, and pauses with a visible buffering state instead of failing. The result is a demo that starts immediately and still covers the full published window. See [`build_site_data.py`](member3_web_writing/web_dashboard/tools/build_site_data.py) and [`viewer.js`](member3_web_writing/web_dashboard/dist/assets/replay/viewer.js).

**2. Making "same route, same seed" enforceable.** The route and SUMO seed are fixed per `(scenario, seed)`, `params_sha` and `git_hash` are written into every KPI file, teleporting is off, unfinished trips stay in the denominator, and one file computes every KPI. The demand generator rejects seeds outside the declared split, so a training seed cannot silently appear in a test table.

**3. Real perception in a browser.** The FP32 model is 36 MB, over the host's 25 MB per-file limit. FP16 halves it to ~19 MB and keeps all five raw classes; INT8 dynamic quantization dropped the truck and firetruck boxes, so it is not used. The browser path uses ONNX Runtime Web's WASM build with a 640×640 letterbox; on `file://` it falls back to a labelled canvas preview rather than a blank result.

---

## 10. Future Roadmap

1. **Run the blind test.** Execute A0–A7 on the reserved seeds `100000–100009`, publish paired 95% CIs, and replace the validation-split headline with the blind result.
2. **Land the shield and policy runtime.** Implement the `shield/` and `rl_engine/` folders, export the PPO policy to ONNX, and benchmark latency on the target edge hardware.
3. **Prove the assurance case.** Add the A7 fault-injection matrix (dropout, freeze, bias, camera loss, controller crash), 4×4 zero-shot transfer, and the equity/CO2 tables in new dashboard tabs.
4. **Pilot in shadow mode.** Run one instrumented junction against the existing cabinet, measure detector health and edge latency, and use the BOM/cost model to decide whether a closed-loop pilot is justified.

---

### Credits

- SUMO: <https://eclipse.dev/sumo/>
- Camera model: <https://github.com/m-11117593-glitch/CAMERA_ML>
- Three.js r147, GSAP 3.12.5, and ONNX Runtime Web 1.31.1 are vendored under `member3_web_writing/web_dashboard/dist/assets/vendor/`; versions, licences, sizes, and hashes are in the [vendor README](member3_web_writing/web_dashboard/dist/assets/vendor/README.md).
- Benchmark numbers trace to `results/handoff/`; simulation numbers trace to `metrics.py`. Nothing here is a field measurement.
