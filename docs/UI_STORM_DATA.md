# Storm simulation data for the UI

945 tropical cyclones that entered the Philippine Area of Responsibility (PAR), 1980–2025. The app never needs to open IBTrACS.
Rebuild with `python -m etl.run_all --only 11`.

| File | Size | Load |
|---|---|---|
| `data/ui/storms_index.json` | 0.3 MB | At start: storm list, search, filters, category names, PAR outline |
| `data/ui/regions.geojson` | 1.2 MB | At start: region outlines, with `region_psgc` |
| `data/ui/storms/<sid>.json` | Up to 0.14 MB | Only when a storm is picked |

## Index: `storms[]`

`sid`, `name`, `local_name`, `season`, `start`, `end`, `peak_wind_kph`, `peak_category`, `size_source`, `max_outer_radius_km`, `n_points`,
`n_regions_within_100km`, `crossed_regions`

## Storm file

The lists below all have the same length. Position `i` in each is one animation frame.

| Field | Meaning |
|---|---|
| `time`, `hours` | UTC time, and hours since the first frame. Usually 3 hours apart, but not always, so time the animation with `hours` |
| `lon`, `lat` | Storm centre |
| `wind_kph`, `category` | 10-minute wind at the centre, and its class (`TD`, `TS`, `STS`, `TY`, `STY`) |
| `pressure_hpa`, `speed_kph`, `heading_deg` | Central pressure, forward speed, direction of movement |
| `outer_radius_km` | Largest radius of the outer wind field |
| `rings.outer`, `rings.kt50`, `rings.kt64` | Outlines `[[lon, lat], ...]` to draw the storm at true size. `null` if there is none at that time |

Also: `bbox` to zoom the map, `outer_threshold_kt`, and `regions`, which lists each region the storm came within 100 km of, with the
distance, wind at the centre and time. `regions[].region_psgc` joins to the priority results.

```python
import json
storm = json.load(open("data/ui/storms/2013306N07162.json", encoding="utf-8"))   # Haiyan (Yolanda)
for i, hour in enumerate(storm["hours"]):
    centre = storm["lon"][i], storm["lat"][i]
    outline = storm["rings"]["outer"][i]      # None before the storm is strong enough
```

## Show these with the simulation

- **Strength:** winds are JTWC 1-minute values × 0.93, put on PAGASA's current scale. They can differ from PAGASA's official class and
  are often higher, so more storms show as Super Typhoon.
- **Size has two sources.** `size_source` is the same for a whole storm:
  - `JTWC` (313 storms, from about 2001): outer ring is 34-knot wind, with a radius for each quadrant.
  - `JMA` (492 storms): outer ring is 30-knot wind, a circle. No 64-knot ring. Its outer ring is wider by definition, so do not compare
    sizes between the two sources.
  - `null` (140 storms, mostly weak): no size data. Show the path only.
- Rings show where such winds could occur around the centre. They are not measured winds on land.
- `null` wind or category means the source has no value for that time.
- **Local names** are filled in for 44 major storms, in `data/reference/storm_local_names.csv`. Those marked "widely known" were typed in
  without a source file, so check them before publishing.
- **Credit:** NOAA IBTrACS v04r01; boundaries from OCHA COD-AB (PSA/NAMRIA).
