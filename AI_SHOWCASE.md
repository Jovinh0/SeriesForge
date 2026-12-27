# AI Showcase — Building SeriesForge with JetBrains AI (PyCharm & WebStorm)

**SeriesForge** was developed across **PyCharm** and **WebStorm** using **JetBrains AI Ultimate** (**Junie** agent sessions) under a human-in-the-loop workflow: every AI-generated pass was checkpointed in Git, inspected via diff review, tested automatically, and verified live in the browser.

---

## JetBrains Agent Session Timeline (5 Sessions)

### 1. Fearless Draft Rules Engine (`PyCharm`)
- **Session:** `Implement Fearless Draft Rules Engine for SeriesForge`
- **Outcome:** Built the deterministic Bo5 rules engine (`seriesforge/engine.py`, `seriesforge/models.py`, `data/sample_series.json`) enforcing Fearless-wide pick locks across both teams, non-carrying game-local bans, independent Plan A / Plan B branching, and role-conflict detection without double-counting.

### 2. Local FastAPI Layer & Contract Tests (`PyCharm`)
- **Session:** `Expose Fearless Draft Rules Through a Local FastAPI...`
- **Outcome:** Added `seriesforge/api.py`, `tests/test_api.py`, and `requirements.txt`, exposing `GET /api/health`, `GET /api/sample`, `POST /api/evaluate`, and `POST /api/validate-pick` with CORS enabled for `localhost:5173` and `127.0.0.1:5173`.

### 3. React + TypeScript Frontend (`WebStorm`)
- **Session:** `Build SeriesForge React frontend`
- **Outcome:** Scaffolded and implemented the initial interactive React + TypeScript + Vite client consuming the live FastAPI endpoints for side-by-side branch evaluation and pick validation.

### 4. Readability Refactor & Demo Presets (`PyCharm` & `WebStorm`)
- **Session:** `Refactor SeriesForge UI with readable comparison a...`
- **Outcome:** Added one-sentence verdict banners, blocker chains, changed-input diffs, full champion names, `Demo: Early Engage Gamble` and `Demo: Non-Carrying Ban` presets, and `.json`/`.md` memo export (Git checkpoint `e3c282a`: `4 files changed, 268 insertions(+), 23 deletions(-)`).

### 5. Flex-Pick Conflict Demo & Compact Pool Controls (`PyCharm`)
- **Session:** `Add Flex-Pick Conflict Demo and Polish SeriesForge UI`
- **Outcome:** Updated 8 files across backend, fixtures, tests, and UI:
  - `data/sample_series.json`: Added `Aegis Warden` as a shared flex champion in Northstar Top (`N-Fable`, `0.76`, `flex-engage`) alongside Jungle (`N-Rill`, `0.89`, `engage`) without breaking the viable baseline.
  - `seriesforge/engine.py`: Refined `_role_conflict_reason(...)` explanations for clearer conflict reporting.
  - `frontend/src/App.tsx` & `frontend/src/styles.css`: Replaced stacked player pools with `Northstar | Southstar` tabs and a compact 2-column role grid, and fixed singular/plural counters (`1 history event retained`, `1 ban active`, `1 Fearless lock`, `1 branch difference`).
  - `frontend/src/scenarios.ts`, `frontend/scenarios.test.mjs`, `tests/test_api.py`, `tests/test_engine.py`: Added the `Demo: Flex-Pick Conflict` preset and matching backend/frontend assertions.

---

## Human Review & Quality Gates

- **Gap detection from live review:** Exporting and inspecting full-page captures revealed that the original fixture lacked overlapping flex champions across roles, scrolled too far through stacked pool sliders, and had pluralization bugs (`1 history events retained`). Those findings drove Session 5 directly.
- **Environment & runtime debugging:** Resolved Windows socket permission conflicts (`WinError 10013`) and stale Vite `command-lock` processes so FastAPI reloaded updated JSON fixtures cleanly.
- **Automated verification checkpoints:**
  - Backend (`pytest -v` on Python `3.15.2`, `pytest 9.2.0`): **20 passed, 1 warning in 0.42s** (non-blocking `StarletteDeprecationWarning` from `httpx` in `TestClient`).
  - Frontend (`npm run build` / `tsc -b && vite build`, `vite v8.4.6`): **2245 modules transformed**, built cleanly in **551ms**.