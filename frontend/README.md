# Risk Overlap Explorer (front end)

A decision-support dashboard for policy makers. It shows where **low local disaster budgets**, **high poverty** and **tropical-cyclone exposure** overlap across 81 Philippine provinces, and includes a 3D cyclone scenario simulation.

It runs fully offline on data derived from the ICARE 2026 repository. A back end can be plugged in later (see [API_CONTRACT.md](API_CONTRACT.md)).

## Run it

```bash
cd frontend
npm install          # once, needs internet
npm run dev          # http://localhost:5173
```

For the presentation laptop, use the production build. It needs no internet:

```bash
npm run build
npm run preview      # http://localhost:4173
```

`dist/` uses relative paths, so any static server works (`npx serve dist`, IIS, nginx). Open the app once before the session, so fonts and three.js are cached.

Rebuild the data from the raw datasets (about 30 s, reads the 116 MB DPWH CSV):

```bash
npm run data         # tools/build-data.mjs + tools/extract-outline.mjs
```

## Pages

| Route | Answers |
| --- | --- |
| `#/` | Landing: full-screen CesiumJS globe with offline topography (shaded relief ×16, contours every 200 m, toggle), welcome screen, guided tour of the top 8 priority provinces, one frosted hover pill anchored to the province pin (name + poverty, amber "in wind field" flag in storm mode; kept inside the screen; labels it would cover are hidden and the rest dim), click a region to fly in and open its Region card (poverty, rank, fund per person; all provinces behind "Show all"), details drawer. **Cyclone simulation** toggle in the top bar: a typhoon crosses the PAR with a rotating cloud vortex, forecast cone, glowing track, damaging-wind ring and wind swath (past storms) or forecast cone (scenarios); provinces in the wind field get amber pins; a compact bar has a typhoon search over 1,022 IBTrACS storms since 1977 plus 4 hypothetical scenarios (PAGASA or international name, year, category or affected province; filters All / Incoming / Landfall only / Super typhoons; sort by most recent, strongest or most provinces; 50 rows at a time as you scroll), play/pause, scrubber, speed and legend; the Region card adds storm facts (in wind field now, reached so far, closest pass). Space plays/pauses, Esc turns it off |
| `#/overview` | Where is the risk? Headline, KPIs, map with 4 lenses, top 7 |
| `#/explorer` | How strong is each link in the chain? Scatter + Spearman ρ, written up honestly |
| `#/area/:id` | Who is affected? Province profile, CI on poverty, budget vs spending |
| `#/priorities` | What should we fund first? Ranked overlap table, rationale, adjustable weights, CSV export |
| `#/simulation` | 3D cyclone scenario: uncertainty cone, timeline, analog storms, live impact panel; 2D fallback |
| `#/summary` | One-page executive summary, "Export as PDF" (browser print) |
| `#/method` | Decision rules, data sources, known gaps |

**Demo mode:** the "Demo" button in the header starts a 3:44 guided tour (10 steps). Keys: `←` / `→` change step, `P` pauses, `Esc` exits.

## Presenting tips

- The simulation picks quality automatically and drops to "Performance" if frames are slow. Choosing **High** by hand turns the automatic drop off.
- If WebGL fails or the GPU context is lost, it switches to the 2D view on its own. You can also choose **2D** at any time.
- `Space` plays or pauses the simulation.
- Every map moves like a web map: drag to pan, right-drag to tilt (3D), scroll to zoom toward the cursor, +/− and reset buttons. Arrow keys pan when the map has focus.
- Hover or click a province to colour its whole region from red (poorest) to green (least poor). On the 3D maps the terrain itself is tinted, using nearest province centre as an approximate boundary.
- On the landing page, `←` / `→` change tour stop and `Esc` leaves the tour.
- The simulation respects `prefers-reduced-motion`: no spinning cloud, no autoplay animation.

## Structure

```
tools/build-data.mjs        derives src/data/generated/provinces.json from ../data (PSA, BLGF, DPWH)
tools/extract-outline.mjs   Philippines coastline from Natural Earth (world-atlas)
src/data/api.ts             data access layer (mock ⇄ VITE_API_BASE, with fallback)
src/data/model.ts           types + derived indicators + published decision rules
src/data/insights.ts        data-generated headline sentences (soften automatically when evidence is weak)
src/data/cyclones.ts        ⚠ illustrative analog cyclone tracks + hypothetical scenarios
src/sim/terrain.ts          elevation tiles → relief mesh (public/terrain, AWS Terrain Tiles)
src/sim/MapScene.ts         shared 3D map: terrain, map-style controls, region poverty lens
src/sim/CycloneScene.ts     cyclone layers on top of MapScene (imperative, outside React)
src/sim/CesiumMap.ts        CesiumJS landing map: offline terrain, relief + contour layers, region lens
src/sim/cesiumBase.ts       tells Cesium where its static files live (public/cesium)
tools/copy-cesium.mjs       copies Cesium's workers/assets to public/cesium (runs before dev and build; git-ignored)
src/pages/Landing.tsx       landing page with guided tour (Cesium first, three.js map as fallback)
src/sim/Cyclone2D.tsx       SVG fallback
src/pages/*                 one file per page
src/demo/DemoMode.tsx       guided auto-play walkthrough
```

## Dependencies added (and why)

| Package | Why |
| --- | --- |
| `three` | 3D landing map and simulation. Uses its bundled `MapControls` (drag pans, right-drag tilts, wheel zooms to cursor), the same gestures as Google Maps. No new package. Plain three.js rather than react-three-fiber, so the render loop stays outside React (smoother on weak laptops) and there is one dependency instead of three. Loaded only on the simulation page and preloaded 1.2 s after start. |
| `cesium` | Landing map, at your request. A real globe with terrain and Google-Earth-style navigation. Used fully offline: no Cesium ion token, no streamed imagery or terrain; elevation comes from the bundled tiles and the relief/contour images are painted in the browser. Cost: a 4 MB chunk (1 MB gzipped) plus 7.6 MB of static files, loaded only on the landing page. If Cesium cannot start or loses the GPU, the page falls back to the three.js map. |
| `d3-geo` | Map projection for the SVG map and 2D fallback (about 30 KB, no wider d3 dependency) |
| `topojson-client`, `world-atlas` | Build-time only: extract the Philippines coastline (Natural Earth, public domain) |
| `@fontsource-variable/inter` | Self-hosted font, so typography is identical offline and on the projector |

## UX laws applied (search the code for the law's name)

| Law | Where |
| --- | --- |
| Hick's Law | `App.tsx` nav (5 + 2 items), `Overview.tsx` map lenses (4), `ui.tsx` `Segmented`, `Landing.tsx` storm controls shown only while the Cyclone simulation is on, `StormSearch.tsx` typeahead + filter tags instead of a long dropdown, `CesiumMap.ts` `setHover` (one pill) |
| Fitts's Law | `global.css` `.nav a` / `.btn` (≥ 44 px targets), `Simulation.tsx` timeline (56 px play button, full-width scrubber), `DemoMode.tsx` controls, `MapView.tsx` draw order |
| Jakob's Law | `global.css` / `App.tsx` conventional top bar, brand left, active underline; `MapScene.ts` / `MapView.tsx` / `MapChrome.tsx` web-map gestures and +/−/reset buttons |
| Miller's Law | `global.css` KPI rows (≤ 4), `Overview.tsx` top list (7), `Landing.tsx` Region card (3 stats; province list behind a disclosure) |
| Von Restorff Effect & Common Region | `CesiumMap.ts` `applyRegion` (rest of the map dimmed, region outlined), `landing.css` `.region-card` stat tiles grouped in one container, amber `.landing__link--storm.is-on` toggle, `.storm-bar` (status, playback and legend in one container), `stormLayer.ts` amber wind ring and pins |
| Proximity & Similarity | `global.css` `.card`; `ui.tsx` shared components; filters sit inside the card they affect |
| Doherty Threshold | `api.ts` (≤ 120 ms mock latency), `DataContext.tsx` (load once, render from memory), `App.tsx` lazy + preload, `CycloneScene.ts` camera easing, `CesiumMap.ts` hover tooltip and immediate fly-to |
| Aesthetic-Usability Effect | `global.css` header comment: one calm palette, spacing scale, type scale |
| Postel's Law | `api.ts` (accepts live or bundled data, tolerates failure), `Priorities.tsx` CSV export, `build-data.mjs` tolerant name matching |

## Data credits

Elevation: AWS Terrain Tiles (Mapzen "Terrarium"; SRTM, GMTED2010, ETOPO1), relief exaggerated ×16 on the Cesium globe and ×22 on the three.js maps. Contours are derived from the same ~1 km data, so they show broad landforms, not survey-grade detail. Sea artefacts in the coarse data are masked with the Natural Earth coastline, so only Philippine land is shown as land. Coastline: Natural Earth.

Typhoon archive (Cyclone simulation on the landing map): NOAA NCEI **IBTrACS v04r01**, Western Pacific (public domain). It holds 1,022 tropical cyclones since 1977 whose best track entered the PAR, with 6-hourly positions, JMA 10-minute winds and pressure, JTWC 50-kt wind radii where reported, Philippine landfall (Natural Earth coastline) and the provinces inside each storm's damaging-wind swath. PAGASA local names come from each storm's first PAGASA bulletin (github.com/pagasa-parser/bulletin-archive, 2020 onwards; 69 storms matched by bulletin time and position, cross-checked against the international name where the bulletin gives it) or from the 9 storms already in `src/data/cyclones.ts`. Other storms show their international name only; no name is guessed. Caveats shown in the app: recent tracks are provisional; where JMA has no wind, the peak is the US 1-minute wind × 0.88 (marked ≈); where JTWC has no radius, the illustrative radius rule is used. The map is offline, so "Incoming / Active" lists only storms still active in the bundled data (none in the current build) plus the 4 hypothetical scenarios.

To refresh it (the raw CSV and PDFs are not committed):

```powershell
node tools/match-pagasa.mjs <folder of first PAGASA bulletins> <ibtracs.WP.list.v04r01.csv>
npm run data:storms -- <ibtracs.WP.list.v04r01.csv> tools/pagasa-names.json
```

## Accessibility

- Colour-blind-safe sequential ramps (single-hue, monotonic lightness), always paired with a legend and numeric labels
- The red→green poverty ramp was requested; it also varies in lightness, and the poverty % is always printed next to each coloured province
- All text meets WCAG AA contrast (ratios are noted in `global.css`)
- Skip link, visible focus ring, keyboard-operable map and chart points, ARIA labels on charts, live regions for loading
- `prefers-reduced-motion` disables animations
- Base font size is 18 px, for projector legibility
