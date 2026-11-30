# Vendored libraries

Downloaded once, pinned, and served from this folder so the dashboard works
offline and on `file://` with no CDN or network access.

| file | version | license | bytes | sha256 |
|---|---|---|---|---|
| `three.min.js` | three.js **r147** (0.147.0) | MIT | 607,784 | `F34446BF875B5FB0DCD93819FFE1D9E182D46634EE855F5D904C6C4AC7CDBC95` |
| `gsap.min.js` | GSAP **3.12.5** | GreenSock standard "no charge" license | 72,214 | `28033E449A31EB3CC396E5BE8B13B63152BF03094288FB5867034321927BCE087` |

Source: `https://unpkg.com/three@0.147.0/build/three.min.js` and
`https://unpkg.com/gsap@3.12.5/dist/gsap.min.js`.

Why these versions:

- **three r147** is the last release that still ships a classic UMD `three.min.js`.
  Every later release is ESM-only, which would break the no-modules rule and
  `file://` loading.
- **GSAP 3.12.5** is a plain classic script with no imports, and its standard
  license covers this non-commercial challenge entry.

Verify a copy with:

```powershell
Get-FileHash assets/vendor/three.min.js -Algorithm SHA256
```

GSAP is optional at runtime: `ui/counters.js` falls back to a
`requestAnimationFrame` count-up when `window.gsap` is missing.
