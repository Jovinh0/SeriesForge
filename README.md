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