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
| `GET /api/boundaries/provinces` | Simplified PSGC province polygons (TopoJSON), to turn the symbol map into a choropleth |
| `GET /api/meta` | Dataset versions and build timestamps, shown in Method & limits |
