# Typhoon Priority Explorer

**An early-warning tool that shows which Philippine regions are most at risk from typhoons, and why, before the next one arrives.**

## 1. Project Title and Overview

Typhoon response often starts after the damage is done. The information that could guide earlier action, such as storm history, poverty, housing quality and past damage, is public, but it sits in separate files from separate agencies.

Typhoon Priority Explorer brings that information together and gives each region a **risk score from 0 to 100**. The score works as an early warning for planning: it points to the regions that need attention first. The parts behind the score help explain what each region may need.

| If a region scores high in | It means | Needs to look at first |
|---|---|---|
| **Hazard** | Storms are frequent or strong, with heavy rain or surge-prone land | Warning systems, evacuation routes, coastal and flood protection |
| **Exposure** | Many families live near typhoon paths | Evacuation space, relief supplies, transport |
| **Vulnerability** | Many families are poor or live in weak housing | Safer housing, cash and livelihood support |
| **Past damage** | Storms have destroyed a large share of homes | Rebuilding to stronger standards, shelter assistance |

With the app, you can:

- See every region's priority class on a 3D map
- Open a region to see which factors and figures drive its score
- Replay 945 tropical cyclones from 1980 to 2025, with their path, strength and, where recorded, size
- Compare local disaster funds per family with priority, year by year
- Print a one-page summary, or export the rankings as CSV

> **What the score is not.** It is not a weather forecast or a probability. It compares regions using past and current data, to support planning between storms. During a storm, follow PAGASA and your local disaster office.

**Where we want to take it.** We hope to make the app predictive, so it can show risk scores for an upcoming tropical cyclone before it arrives. We can't do that yet because we don't have a live PAGASA forecast feed. See [Our goal: risk scores for upcoming cyclones](#our-goal-risk-scores-for-upcoming-cyclones).

## 2. Team Members

<!-- TODO: add team members -->
- [Name] — [Role / Degree Program or Affiliation]

## 3. Policy Overview

<!-- TODO: add policy overview -->

## 4. Technology Stack

| Part | Tools |
|---|---|
| Data pipeline | Python, pandas, NumPy, PyArrow (Parquet files) |
| Maps and spatial analysis | GeoPandas, Shapely, pyproj, Rasterio, Pyogrio |
| Reading government reports | pdfplumber (PDF), python-docx (Word) |
| Risk model | Python and pandas, with settings in [`risk/config.json`](risk/config.json) |
| API | Python standard library, read-only JSON |
| Web app | React 19, TypeScript, Vite, CesiumJS (3D map), D3-geo |
| Testing | pytest, JSON Schema checks, end-to-end smoke test |

```text
Public data ──▶ etl/ (clean and join) ──▶ risk/ (score) ──▶ api/ (serve) ──▶ frontend/ (show)
```

The app runs on your own computer and needs no database, account or API key. After installation, it also works offline.

## 5. Methodology

### The factors we considered

We score all 18 regions, including the Negros Island Region (NIR), on four factors made up of eight indicators. For every indicator, a higher value means more risk.

| Factor (points) | Indicator | Weight in factor | How it is measured |
|---|---|---|---|
| **A. Hazard** (30) | A1 Storm frequency | 20% | Storms passing within 100 km, 2006–2025 |
| | A2 Strongest storm | 30% | Highest wind at a storm's centre while within 100 km, 2006–2025 |
| | A3 Extreme rainfall | 25% | 24-hour rainfall, averaged over each municipality's 3 wettest storms |
| | A4 Storm surge zone | 25% | Share of mapped land with medium or high surge hazard in the worst-case scenario |
| **B. Exposure** (25) | B1 Families near typhoons | 100% | Families within 50 km of a typhoon's centre in an average year |
| **C. Vulnerability** (20) | C1 Poverty | 50% | Share of families who are poor, 2023 |
| | C2 Weak housing | 50% | Share of homes with a light or salvaged roof or wall |
| **D. Past damage** (15) | D1 Houses destroyed | 100% | Houses destroyed by recorded storms, per 1,000 homes, 2006–2024 |

The points show how much each factor counts. We chose them as a judgement, with hazard and exposure counting most, and then tested how much the results depend on them (see [How we checked it](#how-we-checked-it)).

**What we left out.** We also considered preparedness (evacuation centres, responders, equipment), infrastructure damage and economic losses. We found no usable regional data for them, so we removed them rather than guess. **Funding never affects the score.** It is only shown beside it.

### The math

**Step 1: Put every indicator on the same scale.** Knots, millimetres and percentages can't be added together, so we rank the regions on each indicator and turn the rank into 0–100:

$$
\text{indicator score} = 100 \times \frac{\text{rank} - 1}{n - 1}
$$

Here, *n* is the number of regions with data. The lowest value has rank 1 and scores 0; the highest scores 100. Tied regions share the average rank. Using ranks stops one extreme value, such as Yolanda's damage, from overpowering everything else.

**Step 2: Combine indicators into factor scores**, as a weighted average:

$$
A = 0.20\,A_1 + 0.30\,A_2 + 0.25\,A_3 + 0.25\,A_4
\qquad B = B_1
\qquad C = 0.50\,C_1 + 0.50\,C_2
\qquad D = D_1
$$

**Step 3: Combine the factors into the risk score:**

$$
\text{Risk score} = \frac{30A + 25B + 20C + 15D}{90}
$$

We divide by 90 because the four factors' points add up to 90. Our original design had 100 points, with 10 for preparedness.

**Step 4: Assign a class.**

| Score | Class |
|---|---|
| 70 or more | High Priority |
| 40 to below 70 | Moderate Priority |
| Below 40 | Lower Priority |

### Worked example: Bicol Region (Region V)

1. **Hazard:** (0.20 × 73.5) + (0.30 × 91.2) + (0.25 × 62.5) + (0.25 × 75.0) = **76.4**
2. **Other factors:** Exposure = **76.5**, Vulnerability = **61.6**, Past damage = **93.8**
3. **Risk score:** (30 × 76.4 + 25 × 76.5 + 20 × 61.6 + 15 × 93.8) ÷ 90 = **76.0, High Priority**

### How two indicators are calculated

**Families near typhoons (B1).** For each province, we multiply its number of families by the share of its land within 50 km of each typhoon's centre. We add this up over all typhoons, divide by 20 years, then total the provinces in each region:

$$
B_1 = \sum_{\text{provinces}} \text{families} \times \frac{1}{20} \sum_{\text{typhoons}} \frac{\text{land within 50 km}}{\text{total land}}
$$

A family near two typhoons in a year counts twice. PSA's tables give the number and the percentage of poor families, so we calculate total families as *poor families ÷ poverty rate*.

**Houses destroyed (D1).** We add the houses destroyed in two sources that cover different years, so no storm is counted twice:

$$
D_1 = 1000 \times \frac{\text{destroyed 2006–2020 (Red Cross 510)} + \text{destroyed 2021–2024 (DSWD DROMIC)}}{\text{housing units}}
$$

### Missing data

- A missing indicator is left out, not scored as zero. Its factor is still scored if at least 75% of the factor's weight has data.
- A region needs all four factors to get a score. **NIR has no score or class** because its housing and damage data cover only Siquijor. Its score could be anywhere from about 27 to 66.
- Storm surge doesn't apply to the landlocked Cordillera region (CAR), so its hazard score uses the other three indicators.

### How we checked it

- **Recalculation:** a separate script recalculates every score from the published indicator values, and the results match.
- **Sensitivity:** we tried up to 42 variants per region, changing weights, scaling and definitions, and removing indicators and whole factors.
- **Source checks:** we compared the Red Cross 510 data with other sources and rejected the columns that failed.

Full details are in [docs/TYPHOON_RISK_MODEL.md](docs/TYPHOON_RISK_MODEL.md).

## 6. Insights and Analyses

This section has our main findings and policy recommendations. The full analysis is in our [policy brief](docs/POLICY_BRIEF.md).

### Results

| Rank | Region | Risk score | Class | Hazard | Exposure | Vulnerability | Past damage |
|---:|---|---:|---|---:|---:|---:|---:|
| 1 | Region V (Bicol) | **76.0** | High | 76.4 | 76.5 | 61.6 | 93.8 |
| 2 | Region VIII (Eastern Visayas) | **75.1** | High | 74.7 | 58.8 | 77.2 | 100.0 |
| 3 | MIMAROPA | **64.4** | Moderate | 68.1 | 52.9 | 60.7 | 81.2 |
| 4 | Region II (Cagayan Valley) | **59.2** | Moderate | 63.0 | 70.6 | 27.4 | 75.0 |
| 5 | Region IV-A (CALABARZON) | **58.4** | Moderate | 58.7 | 100.0 | 12.1 | 50.0 |
| 6 | Region I (Ilocos) | **57.5** | Moderate | 66.0 | 82.4 | 24.1 | 43.8 |
| 7 | Region VI (Western Visayas) | **56.3** | Moderate | 62.5 | 41.2 | 42.6 | 87.5 |
| 8 | Region VII (Central Visayas) | **53.4** | Moderate | 58.5 | 47.1 | 42.3 | 68.8 |
| 9 | Region III (Central Luzon) | **52.5** | Moderate | 52.3 | 94.1 | 11.9 | 37.5 |
| 10 | Region XIII (Caraga) | **48.5** | Moderate | 55.9 | 17.6 | 70.2 | 56.2 |
| 11 | CAR (Cordillera) | **48.0** | Moderate | 64.1 | 64.7 | 15.4 | 31.2 |
| 12 | NCR (Metro Manila) | **46.9** | Moderate | 54.7 | 88.2 | 0.0 | 25.0 |
| 13 | Region XI (Davao) | **36.5** | Lower | 26.2 | 23.5 | 48.7 | 62.5 |
| 14 | BARMM (Bangsamoro) | **33.4** | Lower | 24.4 | 5.9 | 97.1 | 12.5 |
| 15 | Region X (Northern Mindanao) | **33.3** | Lower | 19.6 | 29.4 | 69.7 | 18.8 |
| 16 | Region IX (Zamboanga Peninsula) | **32.2** | Lower | 19.2 | 11.8 | 96.9 | 6.2 |
| 17 | Region XII (SOCCSKSARGEN) | **19.0** | Lower | 8.4 | 0.0 | 73.0 | 0.0 |
| – | NIR (Negros Island) | – | Unclassified | 51.1 | 35.3 | – | – |

A 0 means the lowest among the regions compared, not zero risk.

### What we found

1. **Bicol and Eastern Visayas stand out.** They were the top two in all 42 variants we tested. Strong storms, poverty and heavy past damage overlap there: about 1 in 5 families is poor in both regions.
2. **Regions with similar scores can need different things.** CALABARZON (58.4) and Western Visayas (56.3) are close, but CALABARZON's score comes mostly from how many families live near typhoon paths, and Western Visayas' from past housing damage.
3. **A lower typhoon score doesn't mean a region is well off.** BARMM and Zamboanga Peninsula have the two highest vulnerability scores. They score lower overall because fewer and weaker storms reach them, but a rare strong storm could hit hard.
4. **The two most exposed regions have some of the lowest local disaster funds per family.** CALABARZON and Central Luzon were in the lowest third of regions every year from 2018 to 2025. In 2025, they had about ₱1,800 per family, against ₱3,371 in CAR. This describes local government budgets only. It does not show whether the funds are enough.
5. **Local governments reported spending about half of their disaster funds.** From 2023 to 2025, they budgeted ₱166.6 billion and reported spending ₱81.6 billion (49%). For the 70% part, which covers prevention and preparedness as well as response and recovery, the rate was 55%. Of 1,723 local governments, 396 spent less than half of that part.
6. **National disaster releases go mostly to recovery.** From 2020 to 2025, ₱43.8 billion was released outside Quick Response Fund top-ups. From the stated purposes, 70% was for recovery and 2.6% for preparedness.

### Policy recommendations

| # | Recommendation | Who | Based on |
|---:|---|---|---|
| 1 | **Use regional risk profiles in pre-disaster risk assessments**, which RA 12287 requires before declaring a state of imminent disaster. Pilot in Bicol and Eastern Visayas | NDRRMC, OCD, regional councils | Findings 1–3 |
| 2 | **Turn unspent local funds into ready-to-use early action plans.** RA 12287 lets local governments use their disaster trust funds for this | Local governments, DILG, OCD | Findings 1, 5 |
| 3 | **Publish a yearly, plain-language report on local disaster funds**, with trust fund balances and reasons for unspent money. Offer technical help before penalties | BLGF, DILG, COA | Finding 5 |
| 4 | **Match support to the factor behind the risk**, starting with the evacuation centre priority list under RA 12076 | NDRRMC, DPWH, DHSUD, DSWD | Findings 2–4 |
| 5 | **Make national releases traceable** by hazard, storm, region and phase, and report preparedness separately | DBM, NDRRMC | Finding 6 |
| 6 | **Open the data needed for early warning:** a machine-readable forecast feed, evacuation capacity and municipal damage records | PAGASA, OCD, DSWD, PSA | Data gaps |

The [policy brief](docs/POLICY_BRIEF.md#4-policy-recommendations) gives the reason, first step and measures of progress.

### Limits to keep in mind

- **Past damage is the weakest factor.** Many municipality records in the 2006–2020 data have no damage reported, and these add nothing to the total, so damage may be understated. Reporting is especially thin in Zamboanga Peninsula, SOCCSKSARGEN and NCR.
- **Some major storms are missing from past damage:** Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms. They still count in storm frequency, strength and exposure.
- **Classes near a cutoff can change with the method.** With a different scaling method, both High Priority regions became Moderate, though they stayed in the top two.
- **Unspent funds are not necessarily misused or lost.** They can move to a trust fund and be used later, and our data does not show those balances. Local figures are self-reported, and 2025 is preliminary.
- **Most 2025 storm tracks are provisional** and may be revised by the source.
- **Regional scores hide local differences.** A low-scoring region can still have high-risk towns.

### Our goal: risk scores for upcoming cyclones

Today, the score shows which regions are most at risk **in general**, based on past storms and current conditions. Our next goal is to show which regions are most at risk **from a specific cyclone that is on its way**.

**What is stopping us.** A predictive score needs live forecasts of a cyclone's path, strength, size and rainfall. The publicly available PAGASA data we could access did not include a live forecast feed that our app can read, and the hackathon rules don't allow intrusive scraping. We chose not to simulate forecasts and present them as real.

**How it would work.** With a forecast feed, we would:

1. Replace the past-storm hazard figures with the cyclone's forecast path, wind and rainfall.
2. Estimate how many families are near the forecast path.
3. Combine this with the poverty, housing and past damage data we already have.
4. Update the scores with every new forecast, and show how uncertain they are.
5. Test the method on past storms, comparing predicted risk with recorded damage, before anyone relies on it.

**How it could help governments and policymakers prepare a region:**

| Area | How a predictive score could help |
|---|---|
| **Budget** | Show where to ready Quick Response Funds and plan emergency purchases before landfall |
| **Relief goods** | Guide where to place food, water, medicine and shelter kits while roads and ports are still open |
| **Evacuation** | Show where to open evacuation centres first, and roughly how many families may need space |
| **People and equipment** | Help decide where to send rescue teams, medical staff, boats, generators and heavy equipment |
| **Early cash support** | Help time cash aid for poor families so they can prepare before the storm |
| **Housing** | Point to areas with many weak homes that may need early evacuation or repair materials |
| **Health services** | Give hospitals time to stock supplies, secure backup power and plan patient transfers |
| **Farming and fishing** | Support advice on early harvest, moving livestock and securing boats |
| **Schools and transport** | Inform decisions on class suspensions, and on ferry and road closures |
| **Power, water and communications** | Help utilities position repair crews and backup equipment |
| **Coordination** | Give national agencies, local governments and aid groups the same list of priorities |
| **Accountability** | Keep a record of predicted risk, to compare later with the action taken and the damage recorded |

The score would support these decisions, not make them. PAGASA would remain the official source of forecasts and warnings.

## 7. Setup and Installation Guide

The results are already included, so **you don't need to download or process any data to run the app.**

### What you need

| Tool | Version | Check that it works |
|---|---|---|
| [Git](https://git-scm.com/downloads) | Any recent version | `git --version` |
| [Python](https://www.python.org/downloads/) | 3.12 or newer | `python --version` |
| [Node.js](https://nodejs.org/) | 20 or newer | `node --version` |

Allow about 2 GB of free space. On Windows, tick **Add python.exe to PATH** when installing Python.

### Run the app

**1. Download the project**

```bash
git clone https://github.com/gdl2250419/icare2026-justiceleague-name.git
cd icare2026-justiceleague-name
```

If there is no `frontend` folder inside, run `git checkout frontend`.

**2. Install the web app's packages** (once)

```bash
npm --prefix frontend install
```

**3. Start it**

```bash
npm run dev
```

**4. Open <http://localhost:5173>** in your browser. To stop the app, press `Ctrl+C` in the terminal.

### Optional: recalculate the scores or run the tests

This needs the Python packages. Create a virtual environment and turn it on:

```powershell
# Windows (PowerShell)
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

```bash
# macOS or Linux
python3 -m venv .venv
source .venv/bin/activate
```

Then, on any system:

```bash
python -m pip install -r requirements.txt
python -m risk.run     # recalculate the scores
npm test               # run every check
```

Rebuilding the cleaned data from the original sources takes about 5.3 GB of downloads, plus some files saved by hand. See [docs/TYPHOON_ETL.md](docs/TYPHOON_ETL.md).

### If something goes wrong

| Problem | Fix |
|---|---|
| `npm.ps1 cannot be loaded because running scripts is disabled` | Type `npm.cmd` instead of `npm` |
| `Activate.ps1 cannot be loaded` | Run `Set-ExecutionPolicy -Scope Process RemoteSigned`, then try again |
| `No usable Python 3.12+ found` | Install Python, then open a new terminal |
| The page says the backend is unavailable | Start the app with `npm run dev` from the main project folder, not from `frontend` |
| Port 8000 is already in use | Choose another port before `npm run dev`. PowerShell: `$env:ICARE_API_PORT=8010`. macOS/Linux: `export ICARE_API_PORT=8010` |

### Project folders

| Folder | Contents |
|---|---|
| `data/` | Hackathon datasets, plus our cleaned tables (`clean/`), lookup tables (`reference/`) and map files (`ui/`) |
| `etl/` | Cleans and joins the data |
| `risk/` | Calculates and checks the scores |
| `outputs/` | Final results, as JSON and CSV |
| `api/` | Serves the results to the app ([endpoints](frontend/API_CONTRACT.md)) |
| `frontend/` | The web app ([details](frontend/README.md)) |
| `docs/` | Method notes and data dictionaries |
| `tests/` | Automated tests |

## 8. Data Source(s)

### Provided by the hackathon

From the [ICARE 2026 Open Data Repository](https://github.com/ncpag-gritlabs-upd/ICARE-2026-Policy-Hackathon):

| Dataset | Used for | File |
|---|---|---|
| Philippine Statistics Authority (PSA), poverty incidence, 2018–2023 | Poverty (C1); number of families (B1 and funds per family) | [`subnational_poverty_incidence_2018_2023`](data/PSA/Poverty/Poverty_Thresholds_Incidence/) |
| PSA, number of poor families, 2018–2023 | Number of families (B1 and funds per family) | [`subnational_poverty_magnitudes_2018_2023`](data/PSA/Poverty/Poverty_Magnitudes/) |
| Bureau of Local Government Finance (BLGF), Local Disaster Risk Reduction and Management Fund, 2018–2025 | Funding comparison and spending analysis only, not the score. 2025 figures are preliminary | [`lgu_ldrrmf_2018_2025`](data/LGF/LDRRMF/) |

- Philippine Statistics Authority. *Official poverty statistics of the Philippines, 2018–2023* [Data set]. OpenSTAT. https://openstat.psa.gov.ph
- Bureau of Local Government Finance. *Local Disaster Risk Reduction and Management Fund, FY 2018–2025* [Data set]. https://blgf.gov.ph/lgu-fiscal-data/

### Public sources we added

All were accessed on December 7, 2026. Links, licences and checksums for the source files are in [`source_manifest.csv`](data/reference/source_manifest.csv).

**Storm tracks (A1, A2, B1 and the storm replay)**

- Gahtan, J., Knapp, K. R., Schreck, C. J., Diamond, H. J., Kossin, J. P., & Kruk, M. C. (2024). *International Best Track Archive for Climate Stewardship (IBTrACS) Project, Version 4r01* [Western Pacific subset; Data set]. NOAA National Centers for Environmental Information. https://doi.org/10.25921/82ty-9e16
- Knapp, K. R., Kruk, M. C., Levinson, D. H., Diamond, H. J., & Neumann, C. J. (2010). The International Best Track Archive for Climate Stewardship (IBTrACS): Unifying tropical cyclone best track data. *Bulletin of the American Meteorological Society, 91*(3), 363–376. https://doi.org/10.1175/2009BAMS2755.1

**Rainfall, housing and damage, 2006–2020 (A3, C2, D1)**

- Masinde, B., Gevaert, C., & van den Homberg, M. (2026). *DSWD Philippines' Municipality Tropical Cyclone Dataset* (Version 1.0) [Data set]. DANS Data Station Social Sciences and Humanities. https://doi.org/10.17026/SS/LTZMW8 (CC BY 4.0). Called "Red Cross 510" in this project, after 510, the Netherlands Red Cross initiative that prepared it.

**Storm surge hazard (A4)**

- University of the Philippines, Project NOAH. *Project NOAH hazard maps: Storm Surge Advisory 4 and 100-year flood* [Data set]. Distributed by BetterGov.PH on Hugging Face. https://huggingface.co/datasets/bettergovph/project-noah-hazard-maps (ODbL 1.0). We also processed the flood maps, but they are not in the score.
- Lapidez, J. P., Tablazon, J., Dasallas, L., Gonzalo, L. A., Cabacaba, K. M., Ramos, M. M. A., Suarez, J. K., Santiago, J., Lagmay, A. M. F., & Malano, V. (2015). Identification of storm surge vulnerable areas in the Philippines through the simulation of Typhoon Haiyan-induced storm surge levels over historical storm tracks. *Natural Hazards and Earth System Sciences, 15*, 1473–1481. https://doi.org/10.5194/nhess-15-1473-2015

**Housing damage, 2021–2024 (D1)**

- Department of Social Welfare and Development, Disaster Response Operations Monitoring and Information Center. *DSWD DROMIC terminal reports* on Maring (2021); Henry, Karding and Neneng (2022); Dodong, Falcon, and Goring, Hanna and Ineng (2023); and Butchoy (2024). https://dromic.dswd.gov.ph. Each report is listed in [`dromic_events.csv`](data/reference/dromic_events.csv). Reports on Quinta, Rolly and Ulysses (2020) were also processed, but they are not in the score.

**Region and province boundaries**

- OCHA Field Information Services Section, National Mapping and Resource Information Authority, & Philippine Statistics Authority. *Philippines – Subnational administrative boundaries (COD-AB)* [Data set]. Humanitarian Data Exchange. https://data.humdata.org/dataset/cod-ab-phl (CC BY-IGO)

**Map background only**

- Mapzen & Amazon Web Services. *Terrain Tiles* [Data set; includes SRTM, GMTED2010 and ETOPO1]. Registry of Open Data on AWS. https://registry.opendata.aws/terrain-tiles/

**Checks and context only, not in the score**

- Netherlands Red Cross 510. (2022). *The Philippines – Typhoon impact data 2014–2020* [Data set]. Humanitarian Data Exchange. https://data.humdata.org/dataset/philippines-typhoon-impact-data-2014-2020 (CC BY)
- Department of Budget and Management. (2020–2025). *Status of National Disaster Risk Reduction and Management Fund (NDRRMF)* [Reports]. https://www.dbm.gov.ph

## 9. Video Pitch Presentation Link

<!-- TODO: add the unlisted YouTube link (5 minutes maximum) -->
