# Smart traffic light dashboard (dist)

Static, zero-build site. Open `index.html` directly, or serve the folder:

```powershell
python -m http.server 8765 --bind 127.0.0.1
# then http://127.0.0.1:8765/index.html
```

Both work. There is no bundler, no npm install, and no `fetch()`:

- every data file is a plain `<script>` that assigns to `window.M3`;
- all site code is a classic script attached to `window.M3` (no `import`/`export`);
- replay frames are loaded by injecting `<script>` tags, so `file://` is fine.

## Pages

| route | file | contents |
|---|---|---|
| `#landing` | `assets/views/landing.js` | hero, three headline numbers, pipeline, scope panels |
| `#algorithm` | `assets/views/algorithm.js` | split-screen replay, KPI cards, ablation chart |

## Data flow

```
tools/build_site_data.py
  -> assets/data/numbers.js       metrics + deltas (single source of truth)
  -> assets/data/geometry.js      mock network geometry
  -> assets/data/replay_files.js  chunk manifest
  -> assets/data/replay_<arm>_c<NN>.js   300 frames per chunk
```

`index.html` never contains a number. Every value on screen is read from
`numbers.js` through `assets/ui/format.js`. A missing metric renders as
`-` plus an `awaiting M1` chip instead of a guess.

## Replay loading

A 1-hour replay is ~12 chunks of ~500 KB, so the page only downloads the
chunk it needs. `assets/replay/loader.js` guarantees:

1. `c00` is requested on mount, so playback can start immediately;
2. if the scrubber jumps to a chunk that is not in memory, the player
   **pauses** and shows `buffering chunk N of 12` instead of throwing on an
   undefined frame;
3. the player resumes automatically when that chunk script fires `onload`;
4. the next chunk is prefetched 45 s before it is needed.

## Status

All 224 metrics are `demo` values produced by the mock simulator, so the page
shows the red `DEMO DATA` chip and every replay pane is labelled `SIMULATION`.
When M1 lands the real replays, rerun the build script without `--mock`; the
chip flips to `M1 data` by itself because the renderer reads `status` from
`numbers.js` rather than hard-coding it.
