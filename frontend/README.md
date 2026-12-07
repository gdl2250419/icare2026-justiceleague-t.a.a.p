# TAAAP: Typhoon Alert and Adaptive Action Platform (front end)

*Tap to Check. Tap to Protect.*

A decision-support dashboard over the backend's **Philippine Regional Typhoon Risk and Priority Assessment** (model v3.0.0, 18 regions). Every number, class, ranking, caveat and storm track on screen comes from the backend API. The front end holds **no data of its own**: if the backend does not answer, the page says so and shows nothing in its place.

How to run the full stack, the architecture and the data contract are in the root [README](../README.md#run-the-app) and in [API_CONTRACT.md](API_CONTRACT.md).

## Run only the front end

The backend API must be running (`python -m api.server` from the repo root, port 8000).

```bash
cd frontend
npm install          # once, needs internet
npm run dev          # http://localhost:5173, proxies /api to http://127.0.0.1:8000
```

Production build: `npm run build`, then `npm run preview` (it also proxies `/api`). To serve `dist/` elsewhere, set `VITE_API_BASE` at build time to the backend's URL (see `.env.example`).

| Script | What it does |
| --- | --- |
| `npm run contract` | Regenerates `src/api/contract.gen.ts` from the JSON Schemas (`../outputs/typhoon_risk/v<model>/schemas`, `../api/schemas`) |
| `npm run contract:check` | Validates every real backend file (all 945 storm files included) against those schemas |
| `npm run smoke` | Starts the API (or uses `ICARE_API_URL`), server-renders every page from real API responses, checks the backend values appear, then swaps two regions' results and checks the page order follows |

## Pages

| Route | Answers | Backend source |
| --- | --- | --- |
| `#/` | Where are the priority regions? Cesium map of the 18 regions in priority-class colours, region card (rank, score, class, factors A–D, method-sensitivity notes, FY funds per family). **Cyclone mode**: replays any of the 945 IBTrACS storms the backend prepared (track, PAR, 50/64-kt rings, outer radius, regions reached within 100 km) | priority, factors, funding, methodology, regions, storms |
| `#/storm/<sid>` | Opens cyclone mode on one storm | storms/<sid> |
| `#/priorities` | Which regions first? Ranked table, factor scores, backend checks, CSV export of backend values | priority, factors, validation |
| `#/area/<psgc>` | Why is this region ranked here? Score gauge with class bands and rank strip, stacked bar of each factor's weighted share, 8 indicators against the median region (raw values and sources), funds per family by year, storms that crossed it by year and category | priority, factors, indicators, funding, storms |
| `#/funding` | Local disaster funds next to priority, per fiscal year, with the backend's flags | funding, priority |
| `#/summary` | One-page printable executive summary: ranking with score bars and class labels, small region map | all model endpoints |
| `#/method` | Four-step flow, weight diagram, class scale, limitations, rank-shift bars from the sensitivity runs, recalculation check, indicator correlation heatmap, left-out items | methodology, validation |

Old links (`#/overview`, `#/explorer`, `#/simulation`) redirect to their replacements.

## Structure

```
src/api/contract.gen.ts   generated types (do not edit) – one per backend schema
src/api/client.ts         the only place that calls the network: cache, ETag revalidation, loading/error/stale states
src/api/model.ts          joins the endpoints per region (by region_psgc), class colours, display formatting only
src/components/ui.tsx     BackendState (loading / error / stale / empty), badges, score bars
src/pages/*               one file per route
src/sim/CesiumMap.ts      Cesium landing map: offline terrain + region grid painted by priority class
src/sim/regionGrid.ts     rasterises the backend's region polygons to a ~1 km grid (land mask + region ids)
src/sim/stormLayer.ts     draws a backend storm file (track, rings, vortex sized by outer_radius_km)
tools/contract.mjs        schema → TypeScript + live validation
tools/dev-all.mjs         starts the API and Vite together (root `npm run dev`)
tools/smoke.mjs           end-to-end smoke test
```

## Dependencies

| Package | Why |
| --- | --- |
| `cesium` | Landing map. Used fully offline: no Cesium ion token, no streamed imagery; elevation from the bundled tiles in `public/terrain`. A 4 MB chunk loaded only on the landing page |
| `d3-geo` | SVG region map on the summary page |
| `@fontsource-variable/inter` | Self-hosted font, identical offline and on a projector |

Removed in the integration: `three`, `world-atlas`, `topojson-client` and their types (the three.js map and the build-time coastline are gone; the land mask now comes from the backend's region polygons).

## UX laws applied (search the code for the law's name)

| Law | Where |
| --- | --- |
| Hick's Law | `App.tsx` nav (3 + 2 items), `StormSearch.tsx` typeahead with 4 filters, storm controls only shown in cyclone mode |
| Fitts's Law | `global.css` ≥ 44 px targets, storm bar play button and full-width scrubber |
| Jakob's Law | conventional top bar, web-map gestures and +/−/reset buttons, normal search box |
| Miller's Law | KPI rows ≤ 4, region card stat tiles (3) |
| Von Restorff & Common Region | region card, highlighted region on the map, storm bar |
| Doherty Threshold | `client.ts` renders cached data at once and revalidates in the background |
| Postel's Law | `client.ts` tolerates a failed refresh (keeps last data, marks it stale), CSV export |

## Data credits

All model data: the backend (`etl/`, `risk/`), see [docs/TYPHOON_RISK_MODEL.md](../docs/TYPHOON_RISK_MODEL.md) and [docs/UI_STORM_DATA.md](../docs/UI_STORM_DATA.md). Storm tracks: NOAA NCEI IBTrACS v04r01 via the backend. Elevation (basemap only, no data values): AWS Terrain Tiles (Mapzen "Terrarium"; SRTM, GMTED2010, ETOPO1), relief exaggerated ×16; contours are derived from the same ~1 km data and show broad landforms only.

## Accessibility

- Priority classes use the backend's four classes with a colour legend and the class name always printed next to the colour
- WCAG AA contrast (ratios noted in `global.css`), skip link, visible focus ring, ARIA labels, live regions for loading and errors
- `prefers-reduced-motion` disables animations; Space plays/pauses a storm, Esc leaves cyclone mode
