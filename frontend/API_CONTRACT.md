# API contract: Risk Overlap Explorer

The front end runs fully offline on bundled data derived from the ICARE datasets. To connect a back end, set `VITE_API_BASE` (for example `VITE_API_BASE=https://api.example.org npm run build`). Every call goes through `src/data/api.ts`. If a request fails or takes longer than 4 seconds, the app silently falls back to the bundled data, so a live demo cannot break because of the network.

Conventions:

- JSON, UTF-8, `GET` only, no authentication needed for public aggregates.
- Money is in **nominal PHP** (not thousands). Percentages are **0–100**. Population is in **thousands** (`…K`).
- `null` means missing or suppressed. Never send `0` for a missing value.
- Province `id` is a lowercase, hyphenated, normalized name (`camarines-sur`, `tawi-tawi`). It must be stable.

---

## 1. `GET /api/provinces`

One record per province (NCR excluded, HUCs excluded from LDRRMF sums). The front end derives exposure, percentiles and the priority score itself, so the decision rules stay visible and adjustable in the UI.

```jsonc
{
  "generatedAt": "2026-12-07T02:10:00.000Z",
  "sources": ["PSA Official Poverty Statistics 2018/2021/2023 …", "BLGF LDRRMF by LGU 2018–2025 …"],
  "notes": { "popEstK": "Derived: poor population ÷ poverty incidence. Approximate." },
  "provinces": [
    {
      "id": "camarines-sur",
      "name": "Camarines Sur",
      "region": "Region V",                 // NCR | CAR | Region I…XIII | Region IV-A | MIMAROPA | NIR | BARMM
      "lat": 13.641, "lon": 123.264,        // representative point (WGS84)
      "coordsSource": "dpwh-median",        // "dpwh-median" | "fallback" | "none"
      "popEstK": 2141.8,                    // thousands of people
      "poverty": [                          // PSA FIES waves
        { "year": 2023, "pct": 29, "ciLow": 25, "ciHigh": 34, "cv": 7, "poorPopK": 621.12, "popEstK": 2141.8 }
      ],
      "ldrrmf": [                           // BLGF, sum of all LGUs in the province
        { "year": 2023, "appPhp": 686851258, "expPhp": 186141785, "qrfExpPhp": 19802470, "lgus": 38 }
      ],
      "ldrrmfPerCapita2023": 321,           // PHP per person
      "ldrrmfUtil2023": 0.271,              // expenditure ÷ appropriation (0–1+)
      "floodCtrlPhp2016_2026": 32394865496, // DPWH flood-control contract value
      "floodCtrlPerCapita": 15125
    }
  ]
}
```

**Back end still needs to:** replace the derived province points (median DPWH contract location) with real centroids from a PSGC boundary file, and add NCR (city-level poverty).

## 2. `GET /api/cyclones/analogs`

Historical tropical cyclones used as analogs **and** as the basis of the exposure index. **This data is currently hand-approximated in the front end and marked "Illustrative" everywhere.** It is the most important gap for the back end to close (source: IBTrACS v4 or PAGASA best-track; impacts from NDRRMC final reports).

```jsonc
[
  {
    "id": "haiyan-2013",
    "name": "Haiyan", "localName": "Yolanda", "year": 2013, "month": "Nov",
    "peakWindKmh": 235,                     // 10-min sustained (state the averaging period!)
    "landfall": "Guiuan (E. Samar), …",
    "deathsReported": 6300,
    "impactNote": "Storm surge in Leyte Gulf …",
    "track": [ { "t": 0, "lat": 7.5, "lon": 134.5, "wind": 230 } ],   // t = hours since first fix
    "illustrative": false                   // set false once sourced from IBTrACS/PAGASA
  }
]
```

Recommended additions: `source`, `sourceUrl`, `windAveragingMinutes`, `affectedPersons`, `damagePhp`, and per-province impact rows (`/api/cyclones/{id}/impacts`).

## 3. `GET /api/cyclones/scenarios`

Hypothetical forecast scenarios for the simulation. Today each scenario is a shifted analog track. A real forecast feed would return its own track and cone.

Used by the Simulation page **and** by the landing map's "Cyclone simulation" mode (`Landing.tsx` → `sim/stormLayer.ts`), which reads the same `label`, `basedOn` and `shift` fields and screens provinces with `sim/track.ts` `impactsAt` / `closestPass`. No new endpoint is needed. The typhoon search in that mode (`data/stormCatalog.ts`) also lists the analogs from section 2 as "Past typhoons" and matches on `name`, `localName`, `year`, `month` and `landfall`, so a real best-track feed should keep those fields.

```jsonc
[
  {
    "id": "ev-approach",
    "label": "Eastern Visayas approach",
    "description": "A hypothetical super typhoon …",
    "basedOn": "haiyan-2013",
    "shift": [0.15, 0],                     // [dLat, dLon] degrees applied to the analog
    "analogIds": ["haiyan-2013", "rai-2021", "bopha-2012"]
  }
]
```

Optional for a live forecast: `track` (same shape as analog tracks), `cone` (GeoJSON Polygon), `issuedAt`, `source`. If `track` is present, the front end should use it instead of `basedOn` + `shift` (a small change in `src/sim/track.ts`).

## 4. Endpoints worth adding next (not yet called by the UI)

| Endpoint | Purpose |
| --- | --- |
| `GET /api/provinces/{id}/lgus` | City/municipality breakdown of LDRRMF and poverty (SAE) for drill-down |
| `GET /api/hazard/exposure?province={id}` | Real hazard exposure (storm-surge, flood and wind return-period maps) to replace the illustrative index |
| `GET /api/boundaries/provinces` | Simplified PSGC province polygons (TopoJSON). Would turn the symbol map into a choropleth and replace the nearest-centre approximation used to tint regions on the 3D terrain (`MapScene.assignOwners`) |
| `GET /api/meta` | Dataset versions and build timestamps, shown in Method & limits |

## 4b. Typhoon archive (bundled today; candidate endpoints)

The landing map's Cyclone simulation reads `src/data/generated/storms.json` (built by `tools/build-storms.mjs` from IBTrACS, loaded lazily as its own 1.3 MB chunk). A back end could serve the same shape from `GET /api/cyclones/archive`, and live advisories from `GET /api/cyclones/active` (same storm shape, `status: "incoming"`, forecast points instead of best-track points).

```jsonc
{
  "newestRecord": "2026-11-11 12:00:00",
  "storms": [{
    "id": "2013306N07162",             // IBTrACS SID
    "intl": "Haiyan", "local": "Yolanda", "localSrc": "app", // "pagasa-bulletin" | "app" | null
    "year": 2013, "start": "2013-11-02", "end": "2013-11-11", "t0": "2013-11-02T06:00:00.000Z",
    "peakWind": 232, "peakCat": "STY", "minPres": 895, // 10-min km/h, PAGASA scale
    "landfall": true, "provinces": ["<province id>"], "status": "past", // or "incoming"
    "provisional": false, "windEst": false, "radiusEst": false,
    "pts": [[0, 66, 1616, 24, 1010, 0]] // [hours since t0, lat×10, lon×10, wind km/h|null, pressure hPa|null, damaging radius km]
  }]
}
```

## 5. Static assets (no endpoint needed)

The 3D maps read elevation from `public/terrain/7/{x}/{y}.png` (35 Terrarium tiles, about 2.7 MB, bundled for offline use; see `public/terrain/SOURCE.md`). The Cesium runtime files are copied to `public/cesium` at build time. A back end does not need to serve any of these. If they fail to load (for example when the build is opened via `file://`), the maps fall back to a flat coastline.
