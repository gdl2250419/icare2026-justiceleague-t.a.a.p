# Regional typhoon priority model (version 3.0.0)

Ranks the 18 regions by typhoon risk, using only factors that have data behind them.

```
python -m risk.run        # needs data/clean/, writes outputs/typhoon_risk/v3.0.0/
python -m pytest
```

## Formula

```
priority_score = (30 × Hazard + 25 × Exposure + 20 × Vulnerability + 15 × Past damage) / 90
```

| Factor | Share | Indicators (weight inside the factor) |
|---|---|---|
| A Hazard | 33.3% | Storms within 100 km (20) · strongest storm (30) · extreme storm rainfall (25) · land in storm surge zones (25) |
| B Exposure | 27.8% | Families within 50 km of a typhoon's centre in an average year (100) |
| C Vulnerability | 22.2% | Family poverty (50) · housing with a light or salvaged roof or wall (50) |
| D Past damage | 16.7% | Houses destroyed by storms per 1,000 housing units (100) |

- The factor weights are those of specification 2.0. Preparedness (10) is removed, so the other 90 points are divided by 90.
- Each indicator becomes 0–100 by rank: `100 × (rank − 1) / (n − 1)`, with tied regions sharing the average rank.
- **High Priority** is 70 or more, **Moderate** 40 to below 70, **Lower** below 40. Classes use the unrounded score.
- Weights and limits are in `risk/config.json`.

## What was removed from specification 2.0, and why

| Removed | Reason |
|---|---|
| Preparedness (all of factor E) | No data on evacuation space, responders, early warning or equipment |
| Infrastructure damage and economic losses | No data |
| Affected population | Only 11 storms from 2020–2024, without Odette, Egay or Kristine |
| Percentage of population exposed | Nearly repeats storm frequency (rank correlation about 0.9) |
| Exposed households | Merged into exposure, which now counts families |
| Vulnerable household share | Only a cash transfer share exists, and it repeats poverty |

## Missing data

- A factor needs at least 75% of its weight. Missing indicators are never set to zero; the others are reweighted inside the same factor.
- A region without all four factors gets no score or class. `score_if_missing_factors_lowest` and `..._highest` show the possible range.
- **NIR is the only such region.** The Red Cross 510 file has only Siquijor there, so housing and past damage are missing.
- Storm surge does not apply to CAR, where every province is landlocked. It is removed from CAR's weights.

## Is the Red Cross 510 file good enough?

`python -m etl.run_all --only 8` cleans it and tests it. Results are in `data/clean/redcross510_quality.json`.

| Column | Check | Result |
|---|---|---|
| Distance to storm track | Against IBTrACS, 200 storm-region pairs | Kept: median gap 3 km |
| Houses destroyed | Against HDX/DROMIC, 78 storm-region pairs | Kept: rank correlation 0.93, total 7% lower. Both sources were compiled by 510, so this is not fully independent |
| Housing units | Against PSA families | Kept: 75–94% in every region except NIR |
| Housing materials | Shares add up | Kept |
| Rainfall | 24-hour and 6-hour values are consistent with storm totals | Kept, but the weakest input: there was no second rainfall source to compare with |
| Buildings in surge zones | Against UP NOAH | **Rejected**: 0% for coastal Western Visayas |
| Poverty, vulnerable groups, cash transfers, population | Undefined, repeated or incomplete | **Rejected** |

Also removed: 302 repeated rows, placeholder values for Manila's 14 districts, and the damage values of Mekkhala (2015),
which were far above DROMIC's.

## Limits to state when showing results

- Scores compare regions with each other. They are not probabilities.
- Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms are missing from **past damage**. Regions they hit are likely
  understated. They are included in storm frequency, strength and exposure.
- The 510 storms are a selection. About half of the typhoons that crossed Ilocos, Cagayan Valley and CAR in 2006–2020 are in it.
- Exposure assumes families are spread evenly inside each province. Family counts are implied by PSA's rounded poverty figures.
- Housing materials come from a census whose year the source does not state. NCR leaves out the City of Manila.
- Preparedness is not measured.

## Checks

- `risk/verify.py` recalculates every score from the published files in plain Python, without using the engine's code.
- Sensitivity: weights, scaling method, dropped indicators and factors, and other definitions. Results are in
  `validation_report.json`. A region is `method_sensitive` if its class changes, or its rank moves by 3 or more, in any variant.

## Funding comparison

- Uses approved LGU disaster funds (LDRRMF appropriations, 2018–2025) per family. It never affects the score.
- Families are used instead of residents because PSA's regional population poverty rates are whole numbers, too coarse for NCR.
- "Relatively low-funded" means the lowest third of regions in that fiscal year. It does not show need or a funding gap.
- LGUs are placed in today's regions by province. Zero appropriations count as not reported. Barili, Cebu in 2022 (PHP 8.29 billion)
  is left out as a likely encoding error.
- National funds are not included: the national budget records them almost entirely as nationwide or head office. NDRRMF releases are a
  different measure and are not mixed in.

## Output files

All are in `outputs/typhoon_risk/v3.0.0/`, as JSON and CSV, with a JSON Schema for each in `schemas/`.

| File | One row per | Use for |
|---|---|---|
| `regional_priority` | Region | Score, class, rank, range, warnings |
| `factor_results` | Region and factor | Factor scores and data coverage |
| `indicator_results` | Region and indicator | Raw value, unit, 0–100 score, weight, source, warnings |
| `funding_comparison` | Region and fiscal year | LGU disaster funds per family |
| `methodology` | – | Weights, formula, input checksums |
| `validation_report` | – | Correlations, sensitivity, left-out rows, limitations |

JSON files hold their rows in `data`. `region_psgc` is a 10-digit string that joins every file. Read it as text in CSV files, or the
leading zero is lost. Missing values are `null` (empty in CSV). Numbers are unrounded.

The earlier feasibility check is in `outputs/typhoon_risk/phase0/`. It was made before the 510 tests, so it lists the surge column as
possibly usable for exposure. It is not.
