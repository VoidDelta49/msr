# Repository findings

Analysis of the local checkout, 2026-12-02. This is a static review; runtime behavior was not verified.

## What it is

ISLA is a mobile-oriented, single-page 3D riding game set on a Philippine-inspired island. It includes configurable motorcycles, cars, walking, pedestrians, interiors, career progression and optional multiplayer. It is an unofficial, non-commercial fan project; see LEGAL.md and THIRD_PARTY.md for the project's legal and dependency notes.

## How it fits together

- `index.html` supplies the UI and import map; `js/menu.js` starts the experience and loads `js/main.js` when playing. ES modules and JSON fetches require an HTTP server, not a `file://` URL.
- The game is data-driven: `data/bikes`, `data/cars`, `data/models` and `data/map/island.json` describe vehicles, models and the world. `js/spec.js` translates a bike and its configuration into physics parameters; `js/physics.js`, `js/drivetrain.js`, `js/tyre.js` and `js/rapier.js` implement the simulation.
- Three.js and Rapier are checked into `vendor/`; no application build step is documented. Rendering supports WebGPU and a WebGL 2 fallback. The service worker caches the single-player application after an online visit, with a separate content-hashed vendor cache.
- `server/worker.js` is a Cloudflare Worker relay with a Durable Object per room. Simulation runs on each client; the relay forwards bounded state and control messages. `server/wx.js` provides weather snapshots. Multiplayer and live weather require connectivity.
- `maker/` contains authoring tools; `tools/` contains a static server, simulation checks, browser checks and content-generation utilities.

## Maintenance observations

- Releases couple `BUILD` in `js/config.js`, versioned imports in `index.html`, and the changelog. `tools/check.mjs` checks this synchronization. Cache behavior makes this important: mismatched versions can leave clients using stale modules.
- `node tools/test.mjs` combines static checks, road and layout checks, Rapier calls, simulations, invariants, fuzzing and regression comparisons against `tools/baseline.json`. Its baseline detects changes in measured behavior, but an intentional physics change requires careful review before updating it.
- Headless simulation does not cover the complete rendered game or all collision behavior. Browser checks are separate, often require Playwright and Chromium, and some skip when those dependencies are absent. A successful headless run alone therefore does not establish browser compatibility or multiplayer correctness.
- The relay validates and rate-limits traffic, but its documentation explicitly notes that origin checks can be forged and that connections spread across many rooms can consume quota. It is a relay, not an authoritative shared physics server.
- Shared orchestration in `js/main.js` and versioned asset lists create integration points where changes to data loading, rendering, or offline assets merit cross-component checks. The service worker derives much of its list from the import map but also explicitly lists data resources, so new fetched data should be checked for offline availability.

## Local verification

Attempted `node tools/test.mjs`, but Node is not installed in this environment (`node: command not found`), so no automated tests or browser checks were run. The documented local server is `node tools/serve.mjs`; the tools documentation specifies Node 22. The review does not establish deployment status or live service behavior.
