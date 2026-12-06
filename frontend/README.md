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
- `Space` plays or pauses the simulation. Drag to orbit, scroll to zoom.
- The simulation respects `prefers-reduced-motion`: no spinning cloud, no autoplay animation.

## Structure

```
tools/build-data.mjs        derives src/data/generated/provinces.json from ../data (PSA, BLGF, DPWH)
tools/extract-outline.mjs   Philippines coastline from Natural Earth (world-atlas)
src/data/api.ts             data access layer (mock ⇄ VITE_API_BASE, with fallback)
src/data/model.ts           types + derived indicators + published decision rules
src/data/insights.ts        data-generated headline sentences (soften automatically when evidence is weak)
src/data/cyclones.ts        ⚠ illustrative analog cyclone tracks + hypothetical scenarios
src/sim/CycloneScene.ts     three.js scene (imperative, outside React)
src/sim/Cyclone2D.tsx       SVG fallback
src/pages/*                 one file per page
src/demo/DemoMode.tsx       guided auto-play walkthrough
```

## Dependencies added (and why)

| Package | Why |
| --- | --- |
| `three` | 3D simulation. Plain three.js rather than react-three-fiber, so the render loop stays outside React (smoother on weak laptops) and there is one dependency instead of three. Loaded only on the simulation page and preloaded 1.2 s after start. |
| `d3-geo` | Map projection for the SVG map and 2D fallback (about 30 KB, no wider d3 dependency) |
| `topojson-client`, `world-atlas` | Build-time only: extract the Philippines coastline (Natural Earth, public domain) |
| `@fontsource-variable/inter` | Self-hosted font, so typography is identical offline and on the projector |

## UX laws applied (search the code for the law's name)

| Law | Where |
| --- | --- |
| Hick's Law | `App.tsx` nav (5 + 2 items), `Overview.tsx` map lenses (4), `ui.tsx` `Segmented` |
| Fitts's Law | `global.css` `.nav a` / `.btn` (≥ 44 px targets), `Simulation.tsx` timeline (56 px play button, full-width scrubber), `DemoMode.tsx` controls, `MapView.tsx` draw order |
| Jakob's Law | `global.css` / `App.tsx` conventional top bar, brand left, active underline |
| Miller's Law | `global.css` KPI rows (≤ 4), `Overview.tsx` top list (7) |
| Proximity & Similarity | `global.css` `.card`; `ui.tsx` shared components; filters sit inside the card they affect |
| Doherty Threshold | `api.ts` (≤ 120 ms mock latency), `DataContext.tsx` (load once, render from memory), `App.tsx` lazy + preload, `CycloneScene.ts` camera easing |
| Aesthetic-Usability Effect | `global.css` header comment: one calm palette, spacing scale, type scale |
| Postel's Law | `api.ts` (accepts live or bundled data, tolerates failure), `Priorities.tsx` CSV export, `build-data.mjs` tolerant name matching |

## Accessibility

- Colour-blind-safe sequential ramps (single-hue, monotonic lightness), always paired with a legend and numeric labels
- All text meets WCAG AA contrast (ratios are noted in `global.css`)
- Skip link, visible focus ring, keyboard-operable map and chart points, ARIA labels on charts, live regions for loading
- `prefers-reduced-motion` disables animations
- Base font size is 18 px, for projector legibility
