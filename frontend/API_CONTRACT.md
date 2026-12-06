# API contract: Typhoon Priority Explorer

The front end reads **only** these endpoints. They are served by `api/server.py` (Python standard library), which returns the backend's own output files **byte for byte**: it never recomputes, rounds, renames or fills in a value. The backend is the source of truth for every field's name, type and meaning.

## One contract, three places that check it

1. **JSON Schemas** are the contract.
   - `outputs/typhoon_risk/v<model>/schemas/*.schema.json` are written by the backend itself (`risk/outputs.py`).
   - `api/schemas/*.schema.json` cover files the backend writes without a schema: storms, regions and health. They also give typed `data` blocks for methodology and validation, where the backend's own schema only says `object`.
2. `npm run contract` (in `frontend/`) generates `src/api/contract.gen.ts` from those schemas. The UI imports types only from there.
3. Three checks run against the real backend files:
   - `npm run contract:check` validates every file, including all storm files;
   - `tests/test_api.py` (pytest) validates every API response;
   - `npm run smoke` renders every page from them.

When the backend changes a schema, regenerate the types. `tsc` will then flag every place in the UI that needs to follow.

## Endpoints (all `GET`, JSON, UTF-8)

| Path | Backend file | Schema | Rows |
| --- | --- | --- | --- |
| `/api/health` | built by the server | `api/schemas/health` | model version, computed-at, which files exist |
| `/api/priority` | `outputs/typhoon_risk/v<model>/regional_priority.json` | `regional_priority` | 18 regions: `priority_score`, `priority_rank`, `priority_class`, completeness, method sensitivity |
| `/api/factors` | `…/factor_results.json` | `factor_results` | factor scores A Hazard, B Exposure, C Vulnerability, D Past damage, per region |
| `/api/indicators` | `…/indicator_results.json` | `indicator_results` | raw value, normalised score and source per indicator and region |
| `/api/funding` | `…/funding_comparison.json` | `funding_comparison` | LGU disaster funds per family, by fiscal year, with flags (not part of the score) |
| `/api/methodology` | `…/methodology.json` | `api/schemas/methodology` | formula, weights, class thresholds, limitations, left-out items |
| `/api/validation` | `…/validation_report.json` | `api/schemas/validation_report` | checks, sensitivity by region, correlations |
| `/api/regions` | `data/ui/regions.geojson` | `api/schemas/regions` | 18 region MultiPolygons (`region_psgc`, `region_short`, `region_name`) |
| `/api/storms` | `data/ui/storms_index.json` | `api/schemas/storms_index` | 945 storms (1980–2025) that entered the PAR, PAR outline, categories |
| `/api/storms/<sid>` | `data/ui/storms/<sid>.json` | `api/schemas/storm` | one track: time, position, wind, category, wind rings, regions passed within 100 km |

Model files share an envelope: `{ schema_version, model_version, calculation_timestamp, …, data: [...] }`. Regions join across endpoints on the 10-digit **`region_psgc`**. `<sid>` is an IBTrACS storm id, `^[0-9]{7}[NS][0-9]{5}$`.

### Errors

| Status | Body | Meaning | UI |
| --- | --- | --- | --- |
| 404 | `{"error":"not_built","path":…,"hint":…}` | the backend has not produced that file yet (run `python -m etl.run_all` / `python -m risk.run`) | "No data" panel with the hint |
| 404 | `{"error":"not_found","path":…}` | unknown path or storm id | "Not found" panel |
| network / timeout | n/a | API not running | "Cannot reach the backend API" with Retry |

### Caching

Each file gets a strong `ETag`, plus `Cache-Control: no-cache`. The client caches each path in memory and revalidates it with `If-None-Match` when the window regains focus or the network comes back. A rebuilt backend therefore shows up without a reload.

If a refresh fails, the UI keeps the last data and shows a **stale** banner with Retry. It never shows invented values.

## Settings

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `ICARE_API_HOST` / `ICARE_API_PORT` | API | `127.0.0.1` / `8000` | listen address |
| `ICARE_CORS_ORIGIN` | API | `*` | `Access-Control-Allow-Origin` (read-only data) |
| `ICARE_OUTPUTS` | API | from `risk/config.json` | model output folder (e.g. to test another model run) |
| `ICARE_UI_DATA` | API | `data/ui` | storm and region files |
| `VITE_API_PROXY` | Vite dev/preview | `http://127.0.0.1:8000` | where `/api` is proxied |
| `VITE_API_BASE` | build | empty (same origin) | backend URL for a build served elsewhere |
| `ICARE_PYTHON` | `npm run dev` | `.venv` Python, else `python` | Python used to start the API |
| `ICARE_API_URL` | smoke test | starts its own API | test against an API already running |
