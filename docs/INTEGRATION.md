# Backend ⇄ front-end integration

This document records how the `backend` branch (Python pipeline) and the `feature/risk-overlap-frontend` branch (React + Vite) were joined on `integrate/backend-frontend`. It also gives the reasons for each decision.

## Rules followed

1. Both tech stacks are kept as they were. Only the bridge pieces were added.
2. The front end holds no data of its own. Mocks, hardcoded arrays and static JSON used as data were removed. If the backend does not produce a value, the UI shows "no data".
3. The backend decides the shape, meaning and emphasis of the data.
4. No backend logic was changed (see "Backend changes" below).
5. No history on `main` was rewritten.

## Architecture

```
etl/  risk/   (Python batch pipeline, unchanged)
   │  python -m etl.run_all ; python -m risk.run
   ▼
outputs/typhoon_risk/v3.0.0/*.json   data/ui/{storms_index.json, storms/*.json, regions.geojson}
   │  read-only, byte for byte
   ▼
api/server.py   (Python stdlib ThreadingHTTPServer, :8000, ETag, CORS)
   │  /api/*      (Vite proxy in dev/preview, or VITE_API_BASE)
   ▼
frontend/src/api/client.ts → model.ts → pages
```

## Bridge choice

The backend is a batch job. It writes JSON files and has no server. Three options were considered:

| Option | Verdict |
| --- | --- |
| Copy backend JSON into the front end at build time | Rejected: it reintroduces static data in the UI, and the UI would go stale after every backend run |
| FastAPI / Flask service | Rejected: adds dependencies, and the backend has nothing to compute per request |
| **Python stdlib read-only API over the output files** | **Chosen**: no new dependency (`requirements.txt` unchanged), the files stay the single source of truth, a rebuilt backend shows up on the next request |

The data contract is the set of JSON Schemas, as described in [frontend/API_CONTRACT.md](../frontend/API_CONTRACT.md).

## UI decision log

| # | Decision | Reason (backend signal) |
| --- | --- | --- |
| 1 | The unit is the **18 regions**, not 81 provinces | The backend models regions only (`region_psgc`); provincial values would have been invented |
| 2 | The home map colours regions by `priority_class` (High / Moderate / Lower / Unclassified) and labels each with its score | Class and score are the backend's headline output; thresholds 70/40 come from `methodology` |
| 3 | The old "risk overlap" lenses, adjustable weights, Spearman scatter, insight sentences and analog/hypothetical cyclones were removed | They were computed in the browser or illustrative. The backend publishes fixed weights and its own validation |
| 4 | Priorities sort by `priority_rank`. Unclassified rows go last and show "no score" | The backend leaves rank null when factors are missing |
| 5 | Every page leads with the backend's `limitations` or method notes where a reader could over-read | `methodology.limitations` (e.g. "scores are not probabilities") |
| 6 | Funding is shown beside priority, never mixed into it. The UI-derived "LGU %" column was dropped | `funding_comparison` says funds are not part of the score; the % was a front-end calculation |
| 7 | Method sensitivity appears on the region card and summary ("rank moves by up to N places") | `regional_priority.method_sensitive` and `validation.sensitivity.by_region` |
| 8 | Cyclone mode replays the backend's 945 IBTrACS storms. The 1,022 storms the front end had built itself were dropped, with their PAGASA name matching and swath model | Rule 2. The backend's storm files are now the only storm source, with its fields (`rings`, `outer_radius_km`, `regions[].first_within_100km`). A size is shown only where `size_source` is not null |
| 9 | The "Incoming / Active" storm filter is kept but always empty, with a note | The backend data covers past seasons only. Saying so is better than hiding the filter users expect |
| 10 | Each data view has loading, error (with the backend's hint), empty and stale states | `client.ts` + `BackendState` |
| 11 | The terrain basemap stays bundled (`public/terrain`) | It is a basemap image, not data shown as a value. The land mask now comes from the backend's region polygons instead of Natural Earth |

## Backend changes

**No backend logic or output changed.** Files added (additive only):

- `api/__init__.py` and `api/server.py`: the read-only API (listen backlog raised to 64 so a page's parallel requests are never refused).
- `api/schemas/*.schema.json`: schemas for the files the backend writes without one.
- `tests/test_api.py`: pytest for the API (byte-for-byte responses, 404 kinds, ETag, schema validation, `not_built`).
- `package.json` (root): one-command scripts.

## Verification

| Check | Result |
| --- | --- |
| `tsc -b`, `eslint`, `vite build` | pass |
| `npm run contract:check` (all backend files incl. 945 storms) | pass |
| `npm run smoke` (every page server-rendered from API data; swapped backend output reorders the page) | pass |
| Mock sweep (`mock`, `fake`, `dummy`, `lorem`, `Math.random`, JSON imports in `src/`) | clean |
| Browser walkthrough: map, region card, cyclone mode, all pages, API stopped → error, failed refresh → stale | pass |
| `python -m pytest` (124 backend + API tests, incl. 27 parallel requests) | pass |
| Real `python -m api.server` + smoke test; API pointed (`ICARE_OUTPUTS`) at a copy with two regions' results swapped → UI order follows | pass |
