# SeriesForge local API

SeriesForge exposes its synthetic Python Fearless Draft engine through FastAPI. It uses only `data/sample_series.json`; it does not load external GRID files.

## Run locally

Install the dependencies and start the API from the project root:

```powershell
python -m pip install -r requirements.txt
python -m uvicorn seriesforge.api:app --reload
```

The API listens at `http://127.0.0.1:8000`. CORS is enabled for Vite at `http://localhost:5173` and `http://127.0.0.1:5173`.

## Endpoints

- `GET /api/health` returns `{"status":"ok"}`.
- `GET /api/sample` returns the synthetic Bo5 series in the same format used by `SeriesState.from_dict`.
- `POST /api/evaluate` accepts independent `plan_a` and `plan_b` series objects. Start with `/api/sample` and edit each branch's `games` picks/bans and `pools` champion confidence values. The response includes Games 4 and 5 viability, legal role options, assignments, Fearless-locked picks, role conflicts, derived confidence scores, and the first blocking reason/location in game/team order.
- `POST /api/validate-pick` accepts a `series`, `game_number`, `team`, `role`, and `champion`, returning `allowed`, `reason`, and a plain-English `explanation`.

For `POST /api/validate-pick`, send the full object returned by `/api/sample` as `series`, plus `game_number`, `team`, `role`, and `champion`. The series object must retain all five games and its player pools.

Run the test suite with `pytest`.

# SeriesForge — Fearless Draft Lab

**SeriesForge** is a Bo5 Fearless Draft planner and what-if comparison lab for League of Legends coaches and analysts (*Cloud9 x JetBrains: Sky's the Limit 2026* — Category 2: LoL Macro & Draft).

Coaches compare **Plan A** (reference branch) against **Plan B** (what-if branch) side by side. Every pick, ban, and confidence edit is evaluated by a deterministic **FastAPI rules engine** that explains **Game 4 and Game 5 viability**, the **first blocking point**, **role conflicts**, and **exhausted pools** in plain English.

---

## Core Rules Modeled

- **Fearless-wide pick locks:** Champions picked in an earlier game become unavailable to **both teams** in later games of the series.
- **Game-local bans:** Bans apply only to their own game and **do not carry over** to subsequent games.
- **Flex-pick conflict detection (no double-counting):** One remaining champion shared across two roles cannot fill both slots at once; the engine flags the exact role conflict.
- **Server-owned derived scores & independent branches:** Editing player confidence sliders or style tags triggers `POST /api/evaluate`, keeping scores and history isolated per branch.

---

## One-Click Demo Scenarios

1. **`Demo: Early Engage Gamble`** — Locks `Tidecaller` (Northstar Support) in Game 1 in **Plan A** vs. `Softglow` in **Plan B**, exposing how early engage pressure exhausts the Support pool while Plan B stays viable.
2. **`Demo: Non-Carrying Ban`** — Demonstrates that banning a champion in Game 1 does **not** block picking that same champion in Game 2.
3. **`Demo: Flex-Pick Conflict`** — Uses the synthetic flex champion `Aegis Warden` (shared between Northstar Top `N-Fable` at `0.76` `flex-engage` and Jungle `N-Rill` at `0.89` `engage`) so **Plan A** triggers a genuine role conflict without double-counting while **Plan B** remains viable.

---

## Architecture & Project Structure

- `seriesforge/engine.py` — Deterministic Fearless Bo5 rules engine (viability checks, role conflict analysis, blocker chains, derived scores).
- `seriesforge/api.py` — FastAPI backend with CORS enabled for Vite local origins (`localhost:5173` and `127.0.0.1:5173`).
  - `GET /api/health` — Service health check.
  - `GET /api/sample` — Loads the synthetic Bo5 fixture (`Northstar` vs. `Southstar`).
  - `POST /api/evaluate` — Evaluates Plan A and Plan B side by side.
  - `POST /api/validate-pick` — Validates an individual pick against Fearless and ban rules.
- `data/sample_series.json` — Local synthetic Bo5 fixture (no external credentials required; structured so external match telemetry such as GRID Esports Data can be adapted cleanly).
- `tests/` — Unit and API contract test suites (`test_engine.py`, `test_api.py`).
- `frontend/` — React + TypeScript + Vite dashboard featuring tabbed `PLAYER POOLS` (`Northstar` | `Southstar`), a compact 2-column role grid, one-sentence verdict banners, blocker chains, changed-input diffs, and memo export/import (`Export memo (.json)`, `Import memo`, `Download summary (.md)`).

---

## Data Notice

This demo runs on a **synthetic Bo5 fixture** (`Northstar` vs. `Southstar`) bundled in `data/sample_series.json` so judges can run and evaluate every rule immediately without external API keys or GRID credentials.

---

## Running Locally (Windows PowerShell)

### 1. Backend (FastAPI)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn seriesforge.api:app --reload
```

Interactive API docs: `http://127.0.0.1:8000/docs`.

### 2. Frontend (React + Vite)

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173` or `http://127.0.0.1:5173`).

> If port `8000` is reserved on Windows (`WinError 10013`), run the backend with `--port 8001` and set `$env:VITE_API_BASE_URL="http://127.0.0.1:8001"` before running `npm run dev`.

---

## Verification

Backend test suite:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

Frontend production build:

```powershell
cd frontend
npm run build
```

---

## AI-Assisted Development

See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) for how **JetBrains AI** (**Junie**) across **PyCharm** and **WebStorm** accelerated engine architecture, FastAPI endpoints, React UI development, refactoring, and automated tests alongside human review checkpoints.

## License

MIT — see [`LICENSE`](./LICENSE).