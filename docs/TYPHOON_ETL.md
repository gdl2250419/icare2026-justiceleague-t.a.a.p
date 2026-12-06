# Typhoon data pipeline

Builds one clean row per region (18 regions, including NIR) in `data/clean/region_features.parquet`.
The risk score is a separate step: see [TYPHOON_RISK_MODEL.md](TYPHOON_RISK_MODEL.md).
Storm files for the simulation are described in [UI_STORM_DATA.md](UI_STORM_DATA.md).

## Run

```
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m etl.run_all --download    # about 5.3 GB of downloads
.venv\Scripts\python -m pytest
```

Leave out `--download` if `data/raw/` is already filled. UP NOAH results are cached in `data/interim/noah/`.
DROMIC reports are not downloaded by the pipeline: every file listed in `dromic_events.csv` must be in
`data/raw/dromic/terminal/`, saved from its `source_url`. The Red Cross 510 file is also saved by hand, as
`data/raw/redcross510/doi-10.17026-ss-ltzmw8/base_inc_data.csv` (DOI 10.17026/SS/LTZMW8).

## Add a DROMIC report

1. On the event's page at `dromic.dswd.gov.ph`, download the file titled **Terminal Report**.
   Numbered reports are cumulative snapshots and must not be added together.
2. Save it, with its original name, in `data/raw/dromic/terminal/<event year>/`.
3. Add a line to `data/reference/dromic_events.csv`. Separate several storms with `;`. Storm IDs are in
   `data/clean/storm_tracks_par.geoparquet`.
4. Run `python -m etl.run_all --from 5`.

A report is left out unless its provinces add up to its regions, its regions to the grand total, and its aid
sources to the aid total. If a table cannot be read, type its province rows and a `GRAND TOTAL` row into
`data/reference/dromic_manual_entries.csv`, entering only the columns the pipeline keeps, in the order shown
in `TABLES` in `etl/s05_dromic.py`.

## How to read the data

- **Poverty** is incidence among families in 2023 (%). `poor_fam_k_2023` is context only: it grows with population.
- **`max_center_wind_10min_kt`** is the storm's strength at its centre while within 100 km, not the wind felt in
  the region. It is `USA_WIND` × 0.93.
- **Storm counts** include weak systems and cover 1980–2025. Larger regions meet more storms.
- **Flood** is the 100-year rainfall scenario. **Surge** is Storm Surge Advisory 4 (over 5 m), a worst case.
  Percentages are of mapped land. Guimaras, Siquijor, Sulu and Tawi-Tawi have no flood map, so they are missing, not zero.
- **Aid** is nominal pesos of relief recorded by DSWD, not reconstruction money. Impact and aid totals cover only the
  reports in `dromic_events.csv`. `validation_report.json` warns while there are fewer than 10.
- **`ndrrmf_*` columns** are national budget releases (DBM release orders) from the National Disaster Risk Reduction
  and Management Fund, 2020–2025. See the next section before using them.
- **Sulu** is in BARMM, as in the PSA poverty tables.

## National budget releases (NDRRMF)

`data/clean/ndrrmf_releases.parquet` has one row per release in DBM's "Status of NDRRMF" reports. The rows add up to
every printed programme total.

- These are **releases to agencies, not spending**, in nominal pesos. Many pay for storms of earlier years.
- **Quick Response Fund top-ups** (`is_qrf`) are stand-by money for any disaster. DBM does not link them to a storm or
  region, so they are in no typhoon or regional figure.
- `ndrrmf_typhoon_single_region_php` counts only typhoon releases that name **one** region. A release naming several
  regions, or none, is not split. `n_ndrrmf_typhoon_shared_releases` counts the shared ones naming each region.
  So a regional figure is a **minimum**, and 0 means no such release was found, not that the region got nothing.
- Releases for a typhoon plus another hazard are in `ndrrmf_typhoon_and_other_single_region_php`.
- **Do not add these to DROMIC aid.** DSWD relief can be paid from the same fund.
- Covers the regular programme only: not Marawi, the 2019 earthquake programme, or the People's Survival Fund.
- The 2020, 2022 and 2025 files stop at 30 November. To use a December file, save it in `data/raw/ndrrmf_releases/`,
  replace the name in `NDRRMF_FILES` (`etl/config.py`), and tag any new releases. The validator's December check
  looks at the file name.
- Hazard, storms, phase and regions were read from each purpose text and are in
  `data/reference/ndrrmf_release_tags.csv`. Correct them there, then run `python -m etl.run_all --from 7`.

## Sources

Links, licences, dates and checksums are in `data/reference/source_manifest.csv`.
NOAA IBTrACS v04r01 · OCHA COD-AB (PSA/NAMRIA) · UP NOAH via BetterGov.PH (ODbL) · DSWD DROMIC ·
DBM Status of NDRRMF ·
Netherlands Red Cross 510 via HDX (CC BY) ·
Red Cross 510 / University of Twente municipality tropical cyclone dataset · PSA poverty statistics (ICARE 2026 repository)
