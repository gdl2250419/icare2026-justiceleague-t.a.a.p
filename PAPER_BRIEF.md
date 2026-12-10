# Paper brief: TAAAP, for the 4-page policy note

Source material for writing the policy note. Every figure is copied from a file in this repository, and the file is named next to it. Where the repository has no answer, this brief says so instead of filling the gap.

Files read: `README.md`, `POLICY_BRIEF.md`, `risk/config.json`, `risk/simulation.py`, `risk/decision.py`, `frontend/src/sim/regionRisk.ts`, `outputs/typhoon_risk/v3.0.0/*.json`, `data/ui/simulation/*.json`, `data/ui/decision/guide.json`, `tests/*.py` and the git history. Model version **3.0.0**, outputs calculated **2026-12-09T05:31:25+00:00**.

---

## 1. What the project does

**TAAAP (Typhoon Alert and Adaptive Action Platform)** is a web app for Philippine disaster planners. It does three things:

1. **It ranks the 18 regions by long-run typhoon risk** (0–100), using storm history, population exposure, poverty, housing and past damage from 2006–2025.
2. **It plays a storm against the regions.** For a storm that is approaching or made up, it shows the regions in reach, when the storm reaches them, how strong it will be and which past storms were similar. It then ranks the regions by that storm's risk to them.
3. **It turns both into an action plan:** what to do, who leads, and by when (72, 48, 24 and 12 hours before impact). It also puts local disaster funds per family next to priority.

The app is advisory. It does not replace decisions by the NDRRMC, OCD, regional councils or local governments, and PAGASA stays the source of forecasts (`risk/decision.py`, `DISCLAIMER`).

### How it differs from the earlier version

The earlier version is the one merged on **7 December 2026** (commit `edd7c42`) and described in `POLICY_BRIEF.md`. It was a **historical regional risk score plus a fund-use analysis**: one 0–100 score per region, and descriptive figures on how much of the local and national disaster funds was spent and on what.

Changes since then (commits `7772c2a`, `4ae0d49`, `855590a`, `446bc0e`, `bb48678`, 10 December 2026):

| | Earlier version (7 Dec) | Current version |
|---|---|---|
| Question answered | Which regions are most at risk in general? Is disaster money spent? | Also: **this storm is coming, so which regions are at most risk from it, and what must be done by when?** |
| Storm handling | Replay of past storms only | Two **hypothetical** forecast storms (Amihan, Bagwis) in 18 speed × intensity scenarios, plus a **custom storm** the user draws |
| Scores | Long-run regional priority score | Same priority score, unchanged, **plus** a storm-level risk score and a per-region storm risk score |
| Similar past storms | None | Each storm is matched against **501 past storms** (1980–2025) on path, speed and intensity |
| Guidance | Findings and recommendations in the brief | Rule-based **action plan**: tier per region, actions by risk driver, lead agencies, legal basis, 72/48/24/12 h windows |
| Pages | Map, rankings, region pages, funds, summary, method | All pages now follow the storm chosen in the "Planning for" bar. New **Action plan** page |

**Not changed:** the long-run risk model (`risk/model.py`, `risk/config.json`), its scores, and the fund analysis. The simulation reads them and never changes them (`tests/test_simulation.py::test_regions_keep_the_backend_priority_as_given`).

**Important for the paper:** the "prediction" is a **demonstration on fictional storms**. The app has **no live PAGASA or JTWC forecast feed** (`risk/simulation.py` docstring; README "Our goal"). It shows what would happen with a forecast. It has not forecast a real storm.

---

## 2. Methods

There are three separate scores. Keep them apart in the paper.

### 2.1 Long-run regional priority score (unchanged)

- **Code:** `risk/model.py`, `risk/indicators.py`, `risk/run.py`. **Settings:** `risk/config.json`. **Full write-up:** `docs/TYPHOON_RISK_MODEL.md`.
- **Step 1, scaling.** For each indicator, the regions are ranked and the rank is turned into a 0–100 score: `score = 100 × (rank − 1) / (n − 1)`. Ties share the average rank (`"normalization": "percentile_rank"`).
- **Step 2, factors.** Each factor is a weighted average of its indicators:

| Factor (points) | Indicator | Weight in factor | Measure |
|---|---|---:|---|
| A Hazard (30) | A1 Storm frequency | 20 | Storms within 100 km, 2006–2025 |
| | A2 Strongest storm | 30 | Highest 10-min centre wind within 100 km, knots |
| | A3 Extreme rainfall | 25 | 24 h rain, mean of each municipality's 3 wettest storms (39 selected storms, 2006–2020) |
| | A4 Storm surge zone | 25 | % of mapped land in medium or high surge hazard (Storm Surge Advisory 4) |
| B Exposure (25) | B1 Families near typhoons | 100 | Families within 50 km of a typhoon centre per average year (storms 2006–2025, families 2023) |
| C Vulnerability (20) | C1 Poverty incidence | 50 | % of families poor, 2023 |
| | C2 Weak housing | 50 | % of housing units with a light or salvaged roof or wall (census year not stated in the source) |
| D Past damage (15) | D1 Houses destroyed | 100 | Per 1,000 housing units, selected storms 2006–2024 |

- **Step 3, score.** `Risk = (30A + 25B + 20C + 15D) / 90`. The divisor is 90 because a planned factor E (preparedness, 10 points) was dropped for lack of data (`config.json` → `removed_from_spec_2_0`).
- **Step 4, class.** High Priority ≥ 70, Moderate 40–<70, Lower < 40.
- **Missing data:** a factor is scored if at least 75% of its weight has data, and a region needs all four factors (`coverage_threshold_pct: 75`, `require_all_factors_for_definitive: true`).
- **Wind conversion:** 1-min winds × 0.93 give 10-min winds, and a storm counts as a typhoon from 64 kt.
- **Funding never enters the score** (`tests/test_risk.py::test_funding_does_not_affect_scores`).

### 2.2 Storm-level risk score for a simulated storm (new)

- **Code:** `risk/simulation.py`, functions `forecast()`, `similarity()`, `outcome()` and `scenario()`. Constants are in `WEIGHTS`, `SIMILARITY`, `PATH_PARTS` and `RAIN`.
- **The forecast is generated by stated rules, not a weather model:**
  - The track is a smooth curve through fixed waypoints at constant forward speed. T0 is 800 km before landfall.
  - Wind follows a set intensity history over the sea and decays over land (Kaplan & DeMaria 1995, background 50 km/h, rate 0.095/h).
  - Pressure comes from wind (Atkinson & Holliday 1977).
  - Wind radii come from simple linear rules on wind speed.
  - The cone radius grows from 30 km at 0 h to 400 km at 120 h.
- **Rainfall is simulated, not observed.** It uses the R-CLIPER rain-rate profile (Tuleya, DeMaria & Kuligowski 2007), computed from the storm's wind. Levels are light < 2.5, moderate 2.5–7.5, heavy 7.5–15 and extreme ≥ 15 mm/h.
- **Similarity to each past storm** (0–100) = 50% path + 20% forward speed + 30% intensity:
  - path = 0.6 × track closeness + 0.4 × regions in common. Track closeness is `exp(−mean track distance / 200 km)`, adjusted for heading. Regions in common use the Jaccard index.
  - speed = `exp(−|Δspeed| / 10 km/h)`.
  - intensity = 0.7 × `exp(−|Δwind near land| / 40)` + 0.3 × `exp(−|Δ48 h wind change| / 40)`.
- **A past storm's land outcome** (0–100) = 100 × (0.6 × its centre wind near land, scaled 62→0 and 280 km/h→100, + 0.4 × min(1, regions reached ÷ 8)).
- **Storm risk score** (0–100) = the sum of five parts, each 0–100 and multiplied by its weight:

| Part | Points | What it measures |
|---|---:|---|
| Forecast intensity near land | 30 | Peak centre wind within 100 km of land, 62 km/h → 0, 280 km/h → 100 |
| Similar past storms | 25 | Land outcome of the 10 most similar past storms, weighted by similarity² |
| Exposure & vulnerability | 25 | Backend factors B and C, `(25B + 20C) / 45`, averaged over the regions in reach and weighted by closeness |
| Regions in reach | 10 | Closeness-weighted regions within 100 km; 6 or more scores 100 |
| Exposure duration | 10 | Hours with land within 100 km of the centre; 36 h or more scores 100 |

- **Levels:** Very high ≥ 75, High ≥ 50, Moderate ≥ 25, Low below that (`LEVELS`).

### 2.3 Per-region storm risk (new; this is what ranks regions on the Action plan, Priorities, Region and Summary pages)

- **Code:** `frontend/src/sim/regionRisk.ts`, `scoreRegionRisk()`. It is computed **in the browser** when a storm is played. It is **not written to any output file.**
- `hazard = 0.5 × wind + 0.2 × duration + 0.3 × past storms`, where:
  - wind = the strongest wind the region feels (a modified Rankine vortex, on the stronger right side of the track), 62→0 and 280 km/h→100;
  - duration = hours at ≥ 89 km/h, with 18 h scoring 100;
  - past storms = land outcomes of the matched past storms weighted by similarity². A storm that crossed the region counts in full, one that passed within 100 km counts at 60%, and others count zero.
- `score = hazard × (0.6 + 0.4 × vulnerability / 100)`, with vulnerability = `(25B + 20C) / 45` from the backend factors.
- **Levels:** Very high ≥ 60, High ≥ 40, Moderate ≥ 20, Low below that.
- **Triage** (`risk/decision.py`, `STORM_TIERS`): Very high or High → **Act now**; Moderate → **Prepare**; Low → **Monitor**, or "Outside this storm's reach" below 1.
- Note that the level cut-offs differ from the storm-level score in 2.2 (60/40/20 here, against 75/50/25 there).

### 2.4 Decision rules (new)

- **Code:** `risk/decision.py`. **Output:** `data/ui/decision/guide.json`.
- **Drivers:** a factor or indicator "drives" a region's risk when its 0–100 score is ≥ 60 (strong at ≥ 80). Each driver maps to a fixed action with lead agencies and legal basis. For example: A4 ≥ 60 → agree surge evacuation triggers; C1 ≥ 60 → pre-arrange anticipatory cash; B ≥ 60 → secure evacuation space and relief stock.
- **Tier:** High → Act first; Moderate → Plan this season; Lower → Maintain; Unclassified → Fill the data gap. A Lower Priority region with vulnerability (C) ≥ 90 is flagged for watch.
- **Confidence** comes from the sensitivity test. It is High if the class changed in ≤ 5% of variants and the rank moved ≤ 3 places, Medium up to 10% and 5 places, and Low otherwise.
- **Storm windows:** these count back 72, 48, 24 and 12 h from when the centre first comes within 100 km of a region. Each action applies only under stated conditions, such as within 100 km, a direct hit, heavy rain (≥ 7.5 mm/h), or poverty, weak housing or surge scoring ≥ 60.

---

## 3. Data sources

| Source | Period | Used in | Feeds the storm prediction? |
|---|---|---|---|
| NOAA **IBTrACS** v04r01, Western Pacific | 1980–2025 (score uses 2006–2025) | A1, A2, B1; storm replay; **library of past storms** | **Yes:** the 501 past storms used for similarity and land outcome |
| **PSA** poverty incidence and magnitudes (hackathon repo) | 2018–2023 (score uses 2023) | C1; family counts for B1, funds per family and planning figures | **Yes,** indirectly through factors B and C |
| **Red Cross 510 / DSWD** municipal TC dataset (Masinde et al. 2026) | 2006–2020 | A3, C2, D1 | **Yes,** C2 through factor C. Its impact figures are shown next to past storms but not scored |
| **UP NOAH** storm surge (SSA4) and 100-year flood maps, via BetterGov.PH | Scenario maps | A4 (flood maps processed, not scored) | No (A4 is used only in the decision conditions) |
| **DSWD DROMIC** terminal reports | 2021–2024 in D1 (2020 processed, not scored) | D1; impacts of past storms shown in the analog list | No (shown for context, `simulation.py` notes) |
| **BLGF LDRRMF** panel (hackathon repo) | 2018–2025 (2025 preliminary) | Funds per family; spending analysis; funding-gap action | No |
| **DBM NDRRMF** status reports | 2020–2025 | Release tagging (policy figures only) | No |
| OCHA/NAMRIA/PSA **COD-AB** boundaries | Current | All region and province geometry | Yes (distances, regions in reach) |
| Netherlands Red Cross 510 impact data 2014–2020 (HDX) | 2014–2020 | Cross-checks only | No |
| Mapzen/AWS terrain tiles | n/a | Map background only | No |

**The storm prediction has no live data input.** Amihan and Bagwis are fictional storms with hand-set waypoints and intensity profiles (`risk/simulation.py`, `STORMS`). A custom storm is whatever the user draws. Links, licences and checksums for every source are in `data/reference/source_manifest.csv`. The README says all sources were accessed on 7 December 2026.

---

## 4. Main outputs, with real numbers

### 4.1 Long-run regional priority (`outputs/typhoon_risk/v3.0.0/regional_priority.json`, `data/ui/decision/guide.json`)

| Rank | Region | Score | Class | Tier | Confidence |
|---:|---|---:|---|---|---|
| 1 | Region V (Bicol) | 76.0 | High | Act first | High |
| 2 | Region VIII (Eastern Visayas) | 75.1 | High | Act first | High |
| 3 | MIMAROPA | 64.4 | Moderate | Plan this season | High |
| 4 | Region II (Cagayan Valley) | 59.2 | Moderate | Plan this season | Medium |
| 5 | Region IV-A (CALABARZON) | 58.4 | Moderate | Plan this season | Medium |
| 6 | Region I (Ilocos) | 57.5 | Moderate | Plan this season | High |
| 7 | Region VI (Western Visayas) | 56.3 | Moderate | Plan this season | Medium |
| 8 | Region VII (Central Visayas) | 53.4 | Moderate | Plan this season | High |
| 9 | Region III (Central Luzon) | 52.5 | Moderate | Plan this season | Medium |
| 10 | Region XIII (Caraga) | 48.5 | Moderate | Plan this season | Medium |
| 11 | CAR | 48.0 | Moderate | Plan this season | Medium |
| 12 | NCR | 46.9 | Moderate | Plan this season | Medium |
| 13 | Region XI (Davao) | 36.5 | Lower | Maintain | Medium |
| 14 | BARMM | 33.4 | Lower | Maintain (vulnerability watch) | Medium |
| 15 | Region X (Northern Mindanao) | 33.3 | Lower | Maintain | High |
| 16 | Region IX (Zamboanga Peninsula) | 32.2 | Lower | Maintain (vulnerability watch) | High |
| 17 | Region XII (SOCCSKSARGEN) | 19.0 | Lower | Maintain | High |
| – | NIR (Negros Island) | – | Unclassified | Fill the data gap | Not rated |

The factor scores (A/B/C/D) for each region are in the README table, section 6, and in `factor_results.json`. For example, Bicol scores A 76.4, B 76.5, C 61.6 and D 93.8.

### 4.2 Simulated storm scenarios (`data/ui/simulation/index.json`; all labelled HYPOTHETICAL)

There are 18 scenarios: 2 storms × 3 forward speeds (12, 20, 30 km/h) × 3 peak intensities (STS 110, TY 165, STY 235 km/h). Each was compared against **501** past storms. The bold rows are the scenarios the app loads.

| Scenario | Storm risk | Level | Landfall (h after T0) | Landfall region | Peak rain (mm/h) |
|---|---:|---|---:|---|---:|
| Amihan slow STS / TY / STY | 50.7 / 62.0 / 75.7 | High / High / Very high | 66.5 | Region VIII | 7.8 / 12.7 / 19.0 |
| Amihan moderate STS / TY | 51.4 / 63.1 | High / High | 40.0 | Region VIII | 7.8 / 12.7 |
| **Amihan moderate STY** | **75.3** | **Very high** | 40.0 | Region VIII | 19.0 |
| Amihan fast STS / TY / STY | 46.7 / 57.4 / 71.1 | Moderate / High / High | 26.75 | Region VIII | 7.8 / 12.7 / 19.0 |
| Bagwis slow STS / TY / STY | 41.7 / 52.7 / 65.0 | Moderate / High / High | 66.75 | Region III | 7.8 / 12.7 / 19.0 |
| Bagwis moderate STS / STY | 37.3 / 60.0 | Moderate / High | 40.0 | Region III | 7.8 / 18.9 |
| **Bagwis moderate TY** | **47.0** | **Moderate** | 40.0 | Region III | 12.7 |
| Bagwis fast STS / TY / STY | 36.7 / 45.3 / 57.5 | Moderate / Moderate / High | 26.75 | Region III | 7.8 / 12.7 / 19.0 |

**Typhoon Amihan, moderate speed, super typhoon** (`amihan-moderate-sty.json`):
- Peak 235 km/h. Landfall at T0+40 h in Eastern Visayas (125.26°E, 12.40°N) at 231 km/h. Land is within 100 km for 41.2 h.
- Score parts: intensity 79.4 (23.8 pts), similar past storms 74.9 (18.7), exposure & vulnerability 63.0 (15.8), reach 70.5 (7.0), duration 100 (10.0).

| Region | Exposure | Hours after T0 | Max centre wind (km/h) | Simulated rain total (mm) | Rain level | Long-run score |
|---|---|---:|---:|---:|---|---:|
| Region VIII | Direct hit | 33.5 | 235 | 290 | extreme | 75.1 |
| Region V | Direct hit | 41.2 | 210 | 268 | heavy | 76.0 |
| Region IV-A | Within 100 km (2 km) | 49.8 | 168 | 286 | heavy | 58.4 |
| MIMAROPA | Direct hit | 50.2 | 168 | 305 | heavy | 64.4 |
| NCR | Within 100 km (91 km) | 63.0 | 152 | 111 | moderate | 46.9 |
| Region III | Within 100 km (84 km) | 65.0 | 152 | 130 | moderate | 52.5 |
| Regions VII, VI, I | Forecast cone only | – | – | 89 / 129 / 54 | moderate / moderate / light | 53.4 / 56.3 / 57.5 |

- Most similar past storms (similarity / land outcome): Betty 1987 (93.6 / 79.3), Durian–Reming 2006 (81.5 / 77.1), Nock-Ten–Nina 2016 (81.2 / 79.3), Nina 1987 (73.7 / 81.7), Xangsane 2006, Melor–Nona 2015, Kammuri–Tisoy 2019 and Angela 1995.

**Typhoon Bagwis, moderate speed, typhoon** (`bagwis-moderate-ty.json`):
- Peak 165 km/h. Landfall at T0+40 h on the Region III coast (122.22°E, 16.46°N) at 138 km/h. Land is within 100 km for 22.2 h.
- Score parts: intensity 38.1 (11.4 pts), similar past storms 38.7 (9.7), exposure & vulnerability 52.1 (13.0), reach 66.7 (6.7), duration 61.8 (6.2).
- Direct hits: Region II (+34.5 h, 145 km/h, 181 mm), Region III (+35.0 h, 144 km/h, 188 mm), CAR (+39.2 h, 141 km/h, 150 mm) and Region I (+42.8 h, 118 km/h, 135 mm). CALABARZON is in the cone only.
- Most similar past storms: Faye 1989 (73.7), Cary 1987 (72.5), Tess 1985 (70.0), Matmo 2025, Pat 1988, Krosa 2013, Nesat–Pedring 2011 and Krovanh 2003.

**Per-region storm risk scores (section 2.3) are not in any file.** They are computed in the browser at playback. To quote them in the paper, read them off the app's Priorities or Action plan page, or add code that writes them out.

### 4.3 Service-need estimates

**The repository has no estimates of evacuation, health, food or water needs.** No quantity of evacuees, food packs, litres of water, beds or medical supplies is computed anywhere. The actions name these services ("Pre-position food packs", "Stock hospitals and check backup power", "Open and stock evacuation centres") but do not size them.

What does exist is **planning figures** per region in `data/ui/decision/guide.json`. These are PSA 2023 families multiplied by the region's shares. The code states they "size preparation and are not forecasts of people affected by any storm" (`risk/decision.py`).

| Region | Families (2023) | Families near typhoon centres / yr (B1) | Poor families | Families × weak-housing share | Surge zone % |
|---|---:|---:|---:|---:|---:|
| Region V | 1,375,468 | 384,056 | 279,220 | 669,862 | 5.8 |
| Region VIII | 1,187,192 | 186,490 | 241,000 | 666,752 | 5.4 |
| MIMAROPA | 818,037 | 127,296 | 133,340 | 428,456 | 7.1 |
| Region II | 926,250 | 308,349 | 66,690 | 235,972 | 1.5 |
| Region IV-A | 4,276,792 | 795,276 | 226,670 | 690,614 | 4.5 |
| Region I | 1,308,690 | 410,357 | 109,930 | 270,499 | 5.3 |
| Region VI | 1,213,980 | 106,873 | 118,970 | 618,302 | 6.3 |
| Region VII | 1,680,163 | 111,861 | 206,660 | 668,957 | 5.8 |
| Region III | 3,115,614 | 608,803 | 177,590 | 401,217 | 3.3 |
| Region XIII | 692,081 | 12,210 | 103,120 | 456,316 | 3.6 |
| CAR | 464,545 | 189,407 | 20,440 | 97,191 | n/a (landlocked) |
| NCR | 3,752,727 | 539,968 | 41,280 | 405,413 | 15.3 |
| Region XI | 1,463,805 | 23,739 | 165,410 | 752,250 | 2.1 |
| BARMM | 836,298 | 940 | 196,530 | 618,015 | 6.0 |
| Region X | 1,234,457 | 35,754 | 227,140 | 663,260 | 1.8 |
| Region IX | 897,851 | 1,099 | 217,280 | 616,859 | 5.4 |
| Region XII | 1,140,647 | 0 | 193,910 | 646,810 | 0.9 |
| NIR | 1,180,708 | 76,029 | 266,840 | – | 4.7 |

The weak-housing column multiplies **families** by a share of **housing units**. The code labels it `households_weak_housing`, so treat it as approximate.

### 4.4 Funding (unchanged from the earlier version)

- **Funds per family vs risk score:** the rank correlation is 0.05 in 2025. I recomputed it from `funding_comparison.json` and got 0.054. It ranges from −0.135 (2022) to 0.12 (2024) over 2018–2025, with 17 regions each year.
- **Funding-gap flag** (Moderate or High priority and funds per family in the lowest third, FY2025): CALABARZON (PHP 1,797/family), Western Visayas (1,957) and Central Luzon (1,807). Davao, Zamboanga Peninsula and SOCCSKSARGEN are in the lowest third too, but are Lower Priority, so they are not flagged.
- **Spending and national release figures:** LDRRMF 2023–2025 shows PHP 166.6 B budgeted and 81.6 B reported spent (49%); 396 of 1,723 local governments spent less than half of the 70% part. Of NDRRMF releases excluding QRF top-ups, 2.6% was for preparedness. These figures come from `POLICY_BRIEF.md` and the README. They are printed by `python -m risk.policy_figures` and are **not stored in an output file**. I did not re-run that script for this brief.

---

## 5. Testing and validation

### 5.1 What has been done, with results

| Check | Where | Result |
|---|---|---|
| **Independent recalculation** of every score from the published indicators | `risk/verify.py` → `validation_report.json` → `independent_verification` | 18 regions checked, largest difference 7.1 × 10⁻¹⁵, passed |
| **Sensitivity**: 45 model variants (weights ±, dropped indicators and factors, equal weights, other scaling, outlier handling, other indicator definitions) | `risk/analysis.py` → `validation_report.json` → `sensitivity` | 42 testable; 3 not testable (dropping A2, C1 or C2). Rank correlation with the baseline was 0.81–1.00. The lowest was "model without factor B" (0.81), then 5–95% capped median/IQR scaling (0.91). Bicol and Eastern Visayas were the top two in all 42 (README). Classes are less stable: 14 of 17 scored regions changed class in at least one variant (README). With median/IQR scaling, both High Priority regions drop to Moderate |
| **Indicator overlap**: correlations, with flagged pairs | `validation_report.json` → `correlations`, `overlapping_pairs` | For example, A1–B1 Spearman 0.72 (flagged: both use storm tracks). Merging C1 and C2 changes a score by at most 2.3 points |
| **Red Cross 510 source checks** | `validation_report.json` → `redcross510_checks` | Rainfall consistency 0.998 of rows; median track-distance gap vs IBTrACS 2.97 km; wind rank correlation vs IBTrACS 0.717. Housing units vs PSA families: ratio 0.75–0.94 for most regions, **0.021 for NIR** (data covers Siquijor only) |
| **Unit and integration tests**: 70 test functions | `tests/` | Risk model (hand-computed scores, class boundaries, missing-data rules, identical reruns, funding not affecting scores), ETL (e.g. DROMIC totals match printed reports), API, decision rules, simulation and storm files |
| **Simulation tests** | `tests/test_simulation.py` | Check internal logic only: the score equals the sum of its weighted parts; a stronger storm never scores lower; a faster storm reaches land sooner; analogs are real past storms sorted by similarity; backend priorities are passed through unchanged; rain follows wind |

The tests were **not run for this brief.** pytest is not installed in the Python available here. The repo's command is `npm test` (pytest, plus the API contract check and an end-to-end smoke test).

### 5.2 What has not been validated

- **No back-test of the storm risk score.** Neither the storm-level score (2.2) nor the per-region storm risk (2.3) has been compared with recorded damage or affected people for any real storm. The README lists this as a step still to do ("Test the method on past storms, comparing predicted risk with recorded damage, before anyone relies on it").
- **The long-run score has not been tested against later outcomes.** The README says the checks "do not show that the score predicts future damage."
- **The weights in the storm scores are judgement calls** (30/25/25/10/10; 50/20/30; 0.6 + 0.4 × vulnerability). They have had no sensitivity analysis, unlike the long-run model's 42 variants.
- **The simulated physics is unchecked against observations:** the forecast track and intensity, the wind radii, the cone sizes and the R-CLIPER rainfall.
- **The decision rules have not been tested in use:** thresholds of 60, 80 and 90, and the 72/48/24/12 h windows. The tests check only that the rules are applied consistently.
- **The planning figures have not been compared** with DSWD or OCD records of evacuees or relief needs.

---

## 6. How the app works end to end

```
Public data ─▶ etl/ (clean, join) ─▶ risk/run.py (priority score)
                                   ─▶ risk/simulation.py (Amihan/Bagwis scenarios, past-storm library)
                                   ─▶ risk/decision.py (actions, tiers, windows)
          ─▶ api/server.py (read-only JSON files) ─▶ frontend/ (React + CesiumJS; per-region storm risk computed here)
```

- **Backend:** batch Python scripts write JSON files. The API (`api/server.py`, standard library only) serves those files **byte for byte** and never recomputes them. It has no database, no login and no live feed.
- **Front end:** React 19, TypeScript, Vite, and CesiumJS for the 3D map. Every number comes from the API. If the API is down, the page says so instead of showing figures.

| Screen (route) | Inputs | Outputs |
|---|---|---|
| **3D priority map** (`#/`) | Click or hover a region; pick a storm to play | Regions in priority-class colours; region card (rank, class, tier, first actions, factors, funds). During playback: track, cone, wind rings, simulated rain, regions coloured by storm risk |
| **Cyclone replay / simulation** (`#/storm/<id>`) | Any of 945 past storms, Amihan or Bagwis, or a **custom storm** (click points or draw a course; set peak wind, forward speed, size and rain); play/pause, 1×/2×/4×, timeline | Track, wind rings (34/50/64 kt), regions within 100 km. For simulated storms: storm risk score, **Act** tab (72/48/24/12 h windows marked open, next, later or closed), **Past storms** tab (matched analogs) |
| **Action plan** (`#/plan`) | Storm in the "Planning for" bar; agency filter | Regions ranked by storm risk with time to impact; each action once, with its regions and deadlines; each region's driver-based actions. CSV export and print |
| **Priorities** (`#/priorities`) | Storm in the "Planning for" bar | Regions ranked by storm risk (felt wind, hours at storm force, similar past storms, people at risk); long-run ranking underneath. CSV export |
| **Region profiles** (`#/area/<code>`) | Region | Storm risk for that region and what to prepare; long-run gauge, factor breakdown, indicators vs the median region, funds per family by year, storms that crossed it |
| **Disaster funds** (`#/funding`) | Fiscal year 2018–2025 | Funds per family next to priority, with backend flags |
| **Executive summary** (`#/summary`) | Storm in the "Planning for" bar | One-page brief: high-risk regions, decisions requested, lead agencies, approve/revise boxes, map by storm risk. Print or PDF |
| **Method & limits** (`#/method`) | none | Method diagrams, weights, class bands, rank changes across the 42 variants, indicator correlations, what was left out |

**Running it:** run `npm run dev` locally. For a live presentation, `npm run present` builds the app and opens a temporary public link through a Cloudflare tunnel. That is not permanent hosting.

---

## 7. Limitations, placeholders and what is not built

### Placeholders and demonstrations

- **Amihan and Bagwis are fictional** (`risk/simulation.py`, `STORMS`). Every scenario file carries `"simulated": true` and a HYPOTHETICAL SIMULATION disclaimer. The advisory time is fixed at `2026-12-10T00:00Z`.
- **There is no live forecast feed** from PAGASA or JTWC. Nothing in the app predicts a real approaching storm.
- **Rainfall is simulated** from wind (R-CLIPER) and is not observed. It is drawn only for simulated storms.
- **The forecast track, intensity, cone and wind radii come from simple stated rules,** not a numerical weather model.
- **Team members are not filled in.** The README still has the `<!-- TODO: add team members and faculty adviser -->` placeholder.
- The README's "Where we want to take it" and "Our goal" sections still describe prediction as entirely future work. They predate the simulation and should be reconciled with the paper.

### Not implemented

- Estimates of evacuation, food, water or health needs (section 4.3).
- Back-testing of any storm score (section 5.2).
- A saved output of the per-region storm risk; it exists only in the browser.
- Preparedness or capacity (factor E): there is no data on evacuation capacity, responders or early warning.
- City or municipal scores; the app is regional only.
- Spending rates, trust fund balances and national releases in the app (they are in the brief only).
- Uncertainty ranges on any score.

### Data and method limits (`validation_report.json` → `limitations`, plus the README)

- Scores rank regions against each other. They are not probabilities or forecasts, and a 0 means lowest among regions, not no risk.
- **NIR has no score:** its housing and damage data cover Siquijor only. Its score could be anywhere from about 27 to 66.
- **Past damage (D1) is the weakest factor.** Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms are missing, so regions they hit, such as Central Visayas and Caraga, are likely understated. Reporting is thin in Zamboanga Peninsula, SOCCSKSARGEN and NCR.
- Rainfall (A3) comes from 39 selected storms. Several pre-2012 northern Luzon typhoons are missing.
- A2 uses centre wind within 100 km, not wind felt in the region. Using the 0.93 factor everywhere may overstate winds over land.
- Surge is a worst-case scenario, not a yearly likelihood. Families are assumed to be spread evenly within each province. The census year for weak housing is not stated in the source.
- Family totals are derived from PSA's rounded poverty figures, so they are approximate.
- Classes depend on the method: with median/IQR scaling, both High Priority regions become Moderate.
- Local fund data is self-reported, and 2025 is preliminary. BARMM's 70% spending equals the budget in about half of its records. Unspent funds are not necessarily misused, because trust fund balances are not in the data. Most 2025 storm tracks are provisional.
- Regional scores hide local differences.

---

## 8. Reproducing the figures

```bash
python -m risk.run            # long-run scores → outputs/typhoon_risk/v3.0.0/
python -m risk.simulation     # 18 scenarios + past-storm library → data/ui/simulation/
python -m risk.decision       # actions, tiers, windows → data/ui/decision/guide.json
python -m risk.policy_figures # prints the LDRRMF and NDRRMF figures
npm test                      # pytest + API contract + smoke test
```
