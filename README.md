# ICARE 2026 POLICY HACKATHON — OPEN DATA REPOSITORY
## Debugging the Bureaucracy: Decision Support Systems for Enhancing Public Sector Accountability

Welcome to the official open data repository for the **ICARE 2026 Policy Hackathon**. This repository houses curated, cleaned, and consolidated datasets designed to help participants build automated, evidence-based decision-support tools for better policy making.

---

## 🌀 TAAAP (Typhoon Alert and Adaptive Action Platform): run the app

Our entry has three parts:

- a Python pipeline that ranks the 18 Philippine regions for typhoon preparedness ([docs/TYPHOON_RISK_MODEL.md](docs/TYPHOON_RISK_MODEL.md));
- a small read-only API over its output files;
- a React dashboard that shows only what the backend produced.

```text
etl/, risk/  ──python -m etl.run_all / risk.run──▶  outputs/typhoon_risk/v3.0.0/*.json, data/ui/*
api/server.py  (Python stdlib, :8000)  ── serves those files byte for byte as /api/* ──▶  frontend/ (Vite :5173)
```

**Setup (once).** You need Python 3.12+ and Node 20+.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # macOS/Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
npm --prefix frontend install
```

**Build the data.** Skip this step if `outputs/` and `data/ui/` are already present.

```powershell
python -m etl.run_all
python -m risk.run
```

**Run both servers with one command:**

```powershell
npm run dev                            # API on http://127.0.0.1:8000, app on http://localhost:5173
```

If PowerShell says *"npm.ps1 cannot be loaded because running scripts is disabled"*, type `npm.cmd` instead of `npm` (for example `npm.cmd run dev`). The alternative is to allow local scripts for your user with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

The two servers can also run separately: `npm run api` and `npm run web`. To check everything, run `npm test`. It runs pytest, the contract check against every backend file, and the end-to-end smoke test.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `ICARE_API_PORT` / `ICARE_API_HOST` | `8000` / `127.0.0.1` | API address (the Vite proxy follows `ICARE_API_PORT`) |
| `ICARE_OUTPUTS` | `outputs/typhoon_risk/v<model_version>` | point the API at another model run |
| `ICARE_UI_DATA` | `data/ui` | storm and region files |
| `ICARE_PYTHON` | `.venv` Python, else `python` | Python used by `npm run dev` |
| `VITE_API_BASE` | same origin | backend URL for a front-end build served elsewhere |

Further reading:

- Data contract and endpoints: [frontend/API_CONTRACT.md](frontend/API_CONTRACT.md).
- Integration decisions: [docs/INTEGRATION.md](docs/INTEGRATION.md).
- Front-end details: [frontend/README.md](frontend/README.md).

---

## 📊 Included Datasets

### Dataset 1: LGU Fiscal, Disaster, and Education Data (BLGF)

This dataset consolidates 5 distinct Bureau of Local Government Finance (BLGF) data streams (`data/LGF/`) into analysis-ready panels. All datasets share a normalized composite `lgu_key` (`province_norm::lgu_norm`) and `fiscal_year` to allow for robust cross-dataset joins. *(Note: FY 2025 figures are preliminary and subject to BLGF audit.)*

| Sub-Dataset | Raw Folder (`data/LGF/`) | File Prefix (`output/`) | Coverage | Dimensions | Primary Focus |
| --- | --- | --- | --- | --- | --- |
| **1. SRE** (Statement of Receipts & Expenditures) | `SRE/` | `lgu_finance_1992_2025` | 1992–2025 | 57,826 × 112 | Comprehensive LGU revenues, expenditures (by sector), and fund balances. |
| **2. ARI** (Annual Regular Income) | `ARI/` | `lgu_ari_2009_2025` | 2009–2025 | 29,107 × 37 | Local revenue effort, IRA/NTA dependency, and 2025 expanded national tax shares. |
| **3. LDRRMF** (Local Disaster Risk Reduction & Mgmt Fund) | `LDRRMF/` | `lgu_ldrrmf_2018_2025` | 2018–2025 | 13,150 × 16 | Appropriations and expenditures across the 70% mitigation fund and 30% Quick Response Fund (QRF). |
| **4. SEF** (Special Education Fund) | `SEF/` | `lgu_sef_2009_2025` | 2009–2025 | 57,848 × 24 | 1% RPT collections for education and school-level/program expenditure breakdowns. |
| **5. ENRD** (Environment & Natural Resources Data) | `ENR/` | `lgu_enr_2018_2023` | 2018–2023 | ~3,000 × ~25 | Extractive industry payments, national wealth shares, and fund utilization for mining/quarrying LGUs. |

---

### Dataset 2: Education and Manpower Development Data (PSA)

This suite consolidates 21 official tables from **Chapter 10 (Education and Manpower Development)** of the Philippine Statistics Authority (PSA) *Philippine Statistical Yearbook* (`data/PSA/Education/`, sourced from DepEd, CHED, TESDA, PRC, Supreme Court, DBM, and PSA FLEMMS) into 8 analysis-ready regional and national datasets. All regional files share standardized `region` codes (`NCR`, `CAR`, `Region I`–`XIII`, `BARMM`, `NIR`, and `PHL`), `is_national_total`, and `fiscal_year` keys for seamless cross-panel joins.

| Sub-Dataset | Raw Folder (`data/PSA/Education/`) | File Prefix (`output/`) | Coverage | Dimensions | Primary Focus |
| --- | --- | --- | --- | --- | --- |
| **2.1 Basic Education Panel** | `Region_Basic_Ed/` | `region_basic_ed_2004_2023` | 2004–2023 | 368 × 36 | Regional Net/Gross Enrolment Rates (Kinder–SHS), public schools, teachers, and textbook distribution (`Tables 10.2a–10.5, 10.10–10.12`). |
| **2.2 Learning Outcomes & Literacy** | `Regional_Learning_Literacy/` | `region_learning_literacy_2013_2024` | 2013–2024 | 144 × 29 | Regional NAT Mean Percentage Scores (G6, G10, G12), Basic & Functional Literacy by sex (`2013, 2019, 2024`), and literacy by attainment (`Tables 10.8–10.9b, 10.13–10.14, 10.16`). |
| **2.3 Regional TVET & Manpower** | `Region_TVET/` | `region_tvet_2016_2024` | 2016–2024 | 168 × 12 | Regional TVET enrollment, graduates, competency assessments, certifications, and trainers trained (`Tables 10.22–10.24, 10.26`). |
| **2.4 National Edu & Finance** | `National_Edu_Finance/` | `national_edu_finance_2000_2024` | 2000–2024 | 25 × 46 | National enrolment by sector/level, Gender Parity Index, GAA agency budgets (DepEd/CHED/TESDA/SUCs), and FIES household education outlays (`Tables 10.1a–10.1b, 10.27–10.28`). |
| **2.5 Functional Literacy by Age** | `National_High_Ed_Skills/` | `national_func_literacy_age_2024` | 2024 | 9 × 13 | 2024 FLEMMS functional literacy headcounts and rates across 8 age cohorts (`10–64`) and sex (`Table 10.15`). |
| **2.6 CHED Disciplines Panel** | `National_High_Ed_Skills/` | `national_ched_disciplines_2010_2020` | 2010–2020 | 242 × 8 | Higher education enrollment and graduates across 21 discipline groups (`Tables 10.17–10.18`). |
| **2.7 Bar Exam & Foreign Students** | `National_High_Ed_Skills/` | `national_high_ed_bar_foreign_1994_2024` | 1994–2024 | 30 × 9 | Supreme Court Bar Exam candidates, passers, and pass rates (`1994–2024`) plus foreign student enrolment (`Tables 10.19, 10.21`). |
| **2.8 PRC Licensure & TVET Sectors** | `National_High_Ed_Skills/` | `national_prc_licensure_2024` & `national_tvet_sectors_2021_2024` | 2021–2024 | 59 × 14 / 100 × 7 | 2024 PRC licensure pass rates by profession/sex (`Table 10.20`) and TVET assessments/certifications across 24 industry sectors (`Table 10.25`). |

---

### Dataset 3: Health and Vital Statistics Data (PSA / DOH)

This suite consolidates official tables from **Chapter 9 (Vital, Health and Nutrition Statistics)** of the Philippine Statistics Authority (PSA) *Philippine Statistical Yearbook* (`data/PSA/Health/`, sourced from PSA Civil Registration, DOH, PhilHealth, and FNRI) across 5 thematic modules. All regional tables share standardized `region` codes (`NCR`, `CAR`, `Region I`–`XIII`, `BARMM`, `NIR`, and `PHL`), `is_national_total`, and `fiscal_year` keys.

| Module | Raw Folder (`data/PSA/Health/`) | Primary Focus |
| --- | --- | --- |
| **3.1 Health Finance** | `Health_Finance/` | Philippine National Health Accounts (PNHA), PhilHealth benefit claims/payouts, and public vs. out-of-pocket health expenditure. |
| **3.2 Health Outcomes** | `Health_Outcome/` | Leading causes of morbidity and mortality, child nutritional status, and immunization coverage. |
| **3.3 Regional Health Infrastructure** | `Region_Health_Infra/` | Licensed public and private hospitals, hospital bed capacity, Barangay Health Stations (BHS), and Rural Health Units (RHUs) by region. |
| **3.4 Regional Health Workers** | `Region_Health_Workers/` | Regional distribution of government doctors, nurses, midwives, dentists, and medical technologists. |
| **3.5 Regional Vital & Mortality** | `Region_Vital_Mortality/` | Registered live births, deaths, infant/maternal mortality rates, and life expectancy by region. |

---

### Dataset 4: Poverty and Income Statistics Data (PSA)

This suite consolidates official **Small Area Estimates (SAE)**, **Official Poverty Statistics**, and **Family Income and Expenditure Survey (FIES)** tables (`data/PSA/Poverty/`) across national, regional, provincial, and city/municipal tiers, enabling direct joins with BLGF fiscal panels (`lgu_key`) and PSA sectoral datasets (`region`).

| Module | Raw Folder (`data/PSA/Poverty/`) | Primary Focus |
| --- | --- | --- |
| **4.1 Official Poverty & Subsistence Incidence** | `Poverty/` | Poverty and subsistence incidence, magnitude of poor families/population, and annual per capita poverty/food thresholds across regions and provinces. |
| **4.2 Small Area Poverty Estimates (SAE)** | `Poverty/` | City- and municipal-level poverty incidence, standard errors, coefficients of variation, and poor population headcounts (`PSA–World Bank` SAE releases). |
| **4.3 Family Income, Expenditure & Inequality** | `Poverty/` | Average family income, expenditure, savings, Gini coefficients, and income decile shares by region. |

---

### Dataset 5: Environment and Natural Resources Data (PSA / DENR)

This suite consolidates official **Chapter 4 (Environment and Natural Resources)** and environmental economic accounts tables (`data/PSA/Environment/`, sourced from DENR-FMB, DENR-EMB, DENR-MGB, PAGASA, and PSA) across 5 thematic modules.

| Module | Raw Folder (`data/PSA/Environment/`) | Primary Focus |
| --- | --- | --- |
| **5.1 Forestry & Land Classification** | `Environment/` | Forest cover, land classification (Alienable & Disposable vs. Forestland), reforestation, and log/lumber production by region. |
| **5.2 Mineral Resources & Mining** | `Environment/` | Metallic and non-metallic mineral production volume and value, mining tenements, and extractive royalties. |
| **5.3 Air, Water & Solid Waste Quality** | `Environment/` | Ambient air quality (`TSP` / `PM10` / `PM2.5`), classified water bodies, and municipal solid waste generation/diversion. |
| **5.4 Climate, Rainfall & Extreme Events** | `Environment/` | Synoptic station rainfall, temperature anomalies, tropical cyclone tracks, and extreme weather damages. |
| **5.5 Environmental Expenditures & Protected Areas** | `Environment/` | NIPAS protected areas, watershed reserves, and government environmental protection expenditures. |

---

### Dataset 6: Agriculture and Crops Production Data (PSA)

This suite consolidates 19 official **PSA OpenSTAT Crops Statistics Division** tables (`data/PSA/Crop/`, covering `1980–2026` for stocks and `2010–2026` for subnational crop panels) into 9 normalized national, regional, and provincial datasets. All subnational panels share standardized `region` codes (`PHL`, `NCR`, `CAR`, `Region I`–`XIII`, `MIMAROPA`, `NIR`, `BARMM`), `geo_level` (`National`, `Region`, `Province`), `fiscal_year`, and `period` (`Quarter 1`–`4`, `Semester 1`–`2`, `Annual`) keys.

| Sub-Dataset | Raw Folder (`data/PSA/Crop/`) | File Prefix (`output/`) | Coverage | Dimensions | Primary Focus |
| --- | --- | --- | --- | --- | --- |
| **6.1 Palay & Corn Production & Area** | `Palay_Corn_Production_Area/` | `subnational_palay_corn_production_area_2010_2026` | 2010–2026 | 183,120 × 15 | Provincial/regional Palay & Corn harvest volume (`MT`), area harvested (`ha`), and yield (`MT/ha`) by ecosystem/type (`Irrigated`, `Rainfed`, `White`, `Yellow`). |
| **6.2 Palay & Corn Fertilizer Use** | `Palay_Corn_Fertilizer/` | `regional_palay_corn_fertilizer_2010_2024` | 2010–2024 | 730 × 13 | Regional inorganic fertilizer application rates (`bags/ha`) and grade shares (`Urea`, `Complete`, `Ammonium Sulfate`, `Ammonium Phosphate`, `Muriate of Potash`). |
| **6.3 Rice & Corn Inventory Stocks** | `Rice_Corn_Stocks/` | `national_rice_corn_stocks_1980_2026` & `regional_rice_corn_stocks_2024_2026` | 1980–2026 | 1,124 × 12 / 380 × 15 | Monthly Rice & Corn stock inventories (`MT`) across Household, Commercial, and NFA sectors. |
| **6.4 Non-Food & Industrial Crops** | `NonFood_Industrial_Crops/` | `subnational_nonfood_industrial_crops_2010_2026` | 2010–2026 | 485,037 × 15 | Provincial/regional production (`MT`), area (`ha`), bearing trees (`Coconut`, `Coffee`, `Cacao`, `Rubber`, `Oil Palm`), and yield across `149` product lines and `126` base crops (`Abaca`, `Tobacco`, `Sugarcane`, fibers, ornamentals). |
| **6.5 Fruit Crops Panel** | `Fruit_Crops/` | `subnational_fruit_crops_2010_2026` | 2010–2026 | 489,946 × 16 | Provincial/regional production (`MT`), orchard area (`ha`), bearing trees/hills/vines, `yield_mt_per_ha`, and `kg_per_bearing_tree` across `83` fruit species/cultivars (`Banana`, `Mango`, `Pineapple`, `Durian`, `Calamansi`, `Papaya`). |
| **6.6 Vegetables & Root Crops** | `Vegetables_Root_Crops/` | `subnational_vegetables_root_crops_2010_2026` | 2010–2026 | 1,652,081 × 16 | Provincial/regional production (`MT`), area (`ha`), and yield (`MT/ha`) across `142` vegetable, spice, and staple root crop lines (`Cassava`, `Camote`, `Onion`, `Garlic`, `Tomato`, `Potato`, `Cabbage`, `Eggplant`). *(Tracked via Git LFS due to 160.8 MB CSV size.)* |
| **6.7 Major Crops & Seasonally Adjusted** | `Major_Crops_and_Seasonally_Adjusted/` | `regional_major_crops_2010_2026` & `national_seasonally_adjusted_crops_2016_2026` | 2010–2026 | 114,538 × 16 / 100 × 7 | Regional non-cereal major crops (`49` base crops, `58` product forms, including `NIR`) plus national quarterly seasonally adjusted `Palay`, `Corn`, `Onion`, and `Tomato` volumes and `QoQ` growth rates. |

---

### Dataset 7: Public Infrastructure, Elections & National Budget Data (BetterGovPH)

This suite consolidates 4 public accountability data modules from **BetterGov.PH** (`CC0 1.0 Universal` — derived from DPWH, Sumbong sa Pangulo, COMELEC/Ateneo Policy Center, and DBM/COA UACS) into 11 analysis-ready contract, project, political dynasty, and line-item budget datasets. All regional and provincial panels share standardized `region` (`NCR`, `CAR`, `Region I`–`XIII`, `MIMAROPA`, `NIR`, `BARMM`), `province`, and `fiscal_year` keys for direct joins with BLGF and PSA datasets. *(Note: Multi-gigabyte raw archives in `data/BetterGov/*/raw/` are excluded from Git tracking to keep repository clones lightweight and are reproducible from BetterGov.PH).*

| Sub-Dataset | Module Folder | File Prefix (`output/BetterGov_*/`) | Coverage | Dimensions | Primary Focus |
| --- | --- | --- | --- | --- | --- |
| **7.1 DPWH Civil Works Contracts** | `BetterGov_DPWH` | `dpwh_contracts_2016_2026` & `dpwh_region_year_panel_2016_2026` | 2016–2026 | 248,220 × 27 / 187 × 14 | Contract-level DPWH infrastructure procurements, ABC vs. award amounts, winning contractors, District Engineering Offices (DEOs), physical accomplishment rates, and regional yearly rollups. |
| **7.2 Flood Control Projects** | `BetterGov_Flood_Control` | `bettergov_flood_control_projects` & `bettergov_flood_control_region_panel` | 2016–2025 | 9,855 × 29 / ~160 × 14 | Geocoded flood mitigation projects (dikes, river walls, drainage, pumping stations) with coordinates (`lat`/`lon`), legislative districts, contractors, contract costs, and regional aggregates. |
| **7.3 OpenHalalan Elections & Dynasties** | `BetterGov_OpenHalalan` | `openhalalan_nle_winners_2001_2025`, `openhalalan_political_dynasty_2004_2022`, & `openhalalan_province_election_panel` | 2001–2025 | 157,333 × 18 / 122,367 × 22 / 1,001 × 15 | National and local election winners (`2001–2025`), Ateneo Policy Center dynasty classifications (`fat`/`thin` dynasty flags, clan size, HHI concentration, `2004–2022`), and province-level election panels. |
| **7.4 Open Budget (GAA & NEP)** | `BetterGov_Open_Budget` | `open_budget_gaa_2020_2026`, `open_budget_gaa_agency_region_panel_2020_2026`, `open_budget_gaa_region_panel_2020_2026`, & `open_budget_nep_vs_gaa_fpap_2020_2026` | 2020–2026 | 4,538,396 × 26 / 7,342 × 14 / 127 × 12 / 835,987 × 13 | Enacted GAA UACS line items (`PS`, `MOOE`, `FinEx`, `CO`), agency-by-region and macro-regional appropriation panels, and PREXC FPAP comparisons between Executive NEP proposals and Enacted GAA budgets. |

👉 *See the `docs/` folder (and `output/BetterGov_*/DATA_DICTIONARY_*.md`) for the official Data Dictionary of each consolidated sub-dataset before running any analysis.*

---

## 🛠️ Decision Support Applications (The 2026 Goal)

The core objective of the ICARE 2026 Hackathon is to move beyond descriptive analysis and build **Decision Support Tools**. Participants are challenged to use these datasets to build concrete artifacts—scorecards, early-warning flags, index rankings, and peer-comparison engines.

Depending on the datasets you choose to combine, you can build:

- **Fiscal Autonomy & Mandanas-Garcia Scorecards:** Classify LGUs by structural dependence on national transfers and evaluate pre/post-2022 NTA shifts (`ARI` + `SRE`).
- **Disaster Fund Readiness & Flood Infrastructure Audits:** Flag LGUs with frozen Quick Response Funds or underutilized mitigation budgets alongside geocoded DPWH flood control project placements and extreme weather damages (`LDRRMF` + `ARI`/`SRE` + `Environment` + `BetterGov_Flood_Control`).
- **Education Spending Quality & Learning Outcome Indexes:** Link LGU Special Education Fund (`SEF`) burn rates and public school resource inputs (`teachers`, `schools`) with regional NAT mastery and Senior High/TVET absorption (`SEF` + `region_basic_ed` + `region_learning_literacy` + `region_tvet`).
- **Skills Mismatch & Licensure Quality Monitors:** Benchmark higher education discipline growth and TVET sectoral certifications against PRC licensure pass rates and regional workforce needs (`national_ched_disciplines` + `national_prc_licensure` + `national_tvet_sectors`).
- **Extractive Revenue Transparency & Utilization Audits:** Track national wealth share disclosures and flag unspent or payroll-heavy mining funds (`ENRD` + `ARI` + `Environment`).
- **Health Equity & Service Delivery Trackers:** Combine LGU health spending (`SRE` Health/Nutrition/Population sector) with regional hospital bed capacity, health worker density, and vital mortality outcomes (`Dataset 1` + `Dataset 3`).
- **Poverty Targeting & Spatial Equity Monitors:** Cross-reference municipal/provincial Small Area Poverty Estimates (`SAE`) with LGU fiscal capacity (`ARI`/`SRE`) and basic service delivery (`Education`, `Health`, `Crops`) (`Dataset 1` + `Dataset 4`).
- **Food Security, Inflation Early-Warning & Agricultural Productivity Indexes:** Combine provincial crop yields (`Palay`, `Corn`, `Onion`, `Tomato`, `Coconut`, `Banana`) and rice/corn buffer stocks with fertilizer intensity, seasonal weather shocks, and rural poverty incidence (`Dataset 6` + `Dataset 4` + `Dataset 5`).
- **Budget Absorption, Procurement & Political Economy Monitors:** Reconcile enacted DBM GAA infrastructure appropriations against procured DPWH civil-works contracts, contractor concentration, and provincial political dynasty continuity (`BetterGov_Open_Budget` + `BetterGov_DPWH` + `BetterGov_OpenHalalan` + `Dataset 4`).

---

## 📂 Repository Structure

```text
├── data/
│   ├── LGF/                                       # Dataset 1: Raw BLGF Excel Files
│   │   ├── ARI/
│   │   ├── ENR/
│   │   ├── LDRRMF/
│   │   ├── SEF/
│   │   └── SRE/
│   ├── PSA/
│   │   ├── Education/                             # Dataset 2: Raw PSA Chapter 10 CSV Files
│   │   │   ├── National_Edu_Finance/
│   │   │   ├── National_High_Ed_Skills/
│   │   │   ├── Regional_Learning_Literacy/
│   │   │   ├── Region_Basic_Ed/
│   │   │   └── Region_TVET/
│   │   ├── Health/                                # Dataset 3: Raw PSA Chapter 9 CSV Files
│   │   │   ├── Health_Finance/
│   │   │   ├── Health_Outcome/
│   │   │   ├── Region_Health_Infra/
│   │   │   ├── Region_Health_Workers/
│   │   │   └── Region_Vital_Mortality/
│   │   ├── Poverty/                               # Dataset 4: Raw PSA Poverty & FIES Files
│   │   ├── Environment/                           # Dataset 5: Raw PSA Chapter 4 / DENR Files
│   │   └── Crop/                                  # Dataset 6: Raw PSA OpenSTAT Crops CSV Files
│   │       ├── Fruit_Crops/
│   │       ├── Major_Crops_and_Seasonally_Adjusted/
│   │       ├── NonFood_Industrial_Crops/
│   │       ├── Palay_Corn_Fertilizer/
│   │       ├── Palay_Corn_Production_Area/
│   │       ├── Rice_Corn_Stocks/
│   │       └── Vegetables_Root_Crops/
│   └── BetterGov/                                 # Dataset 7: BetterGov.PH Suites (raw/ gitignored)
│       ├── DPWH_Projects/
│       ├── Flood_Control/
│       ├── OpenHalalan/
│       └── Open_Budget_Data/
├── docs/                                          # Official Data Dictionaries & Hackathon Materials
└── requirements.txt                               # Recommended Python dependencies for data analysis

```

---

## 🚀 Getting Started

1. **Clone the repository (with Git LFS for large CSVs) and install the recommended data science libraries:**

```bash
git lfs install
git clone [https://github.com/ncpag-gritlabs-upd/ICARE-2026-Policy-Hackathon.git](https://github.com/ncpag-gritlabs-upd/ICARE-2026-Policy-Hackathon.git)
cd ICARE-2026-Policy-Hackathon

python3 -m venv .venv
source .venv/bin/activate  # On Windows: .\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

```

2. **Load the Data (Recommended):**
Each sub-dataset is distributed in `.parquet`, `.csv`, and `.xlsx` formats in `output/` (with `.parquet` + `.csv` or `.parquet`-only for multi-million-row tables exceeding Excel's 1.04M-row ceiling). Use Parquet for high-performance analysis in pandas, polars, or DuckDB:

```python
import pandas as pd

# Dataset 1: BLGF LGU Fiscal Panels
df_sre = pd.read_parquet("output/lgu_finance_1992_2025.parquet")
df_sef = pd.read_parquet("output/lgu_sef_2009_2025.parquet")

# Dataset 2: PSA Education & Manpower Panels
df_ed = pd.read_parquet("output/region_basic_ed_2004_2023.parquet")
df_lit = pd.read_parquet("output/region_learning_literacy_2013_2024.parquet")

# Dataset 6: PSA Agriculture & Crops Panels
df_palay = pd.read_parquet("output/Palay_Corn_Production_Area/subnational_palay_corn_production_area_2010_2026.parquet")
df_stocks = pd.read_parquet("output/Rice_Corn_Stocks/national_rice_corn_stocks_1980_2026.parquet")

# Dataset 7: BetterGov Public Infrastructure, Elections & Open Budget
df_dpwh = pd.read_parquet("output/BetterGov_DPWH/dpwh_contracts_2016_2026.parquet")
df_flood = pd.read_parquet("output/BetterGov_Flood_Control/bettergov_flood_control_projects.parquet")
df_dynasty = pd.read_parquet("output/BetterGov_OpenHalalan/openhalalan_political_dynasty_2004_2022.parquet")
df_gaa = pd.read_parquet("output/BetterGov_Open_Budget/open_budget_gaa_region_panel_2020_2026.parquet")

```

3. **Review Critical Data Dictionary Caveats Before Modeling:**

* **Summary Row & Hierarchy Filtering (`is_national_total`, `is_crop_total`, `crop_hierarchy_level`, `is_line_item`):**
* In PSA regional/provincial panels, always filter `is_national_total == 0` (excluding `region == "PHL"`) and `is_regional_total == 0` when summing across subnational units.
* In Crop panels, filter `is_crop_total == 0` (or `crop_hierarchy_level == 0` in `Vegetables_Root_Crops`) and `is_subprovince_split == 0` (to avoid double-counting `Maguindanao` alongside `Maguindanao del Norte`/`Sur`).
* In `open_budget_gaa_2020_2026.parquet`, always filter `is_line_item == 1` to exclude structural PREXC header/rollup rows (`amount_thousand_php = 0.0`).


* **Multi-Product Area & Bearing Tree Deduplication:** In `NonFood_Industrial_Crops` and `regional_major_crops`, crops with multiple harvested forms (e.g., `Coconut`, `Coffee`, `Rubber`) repeat `area_planted_harvested_ha` and `bearing_trees_hills_vines` across product lines. Deduplicate by `(crop_base, geo_name, fiscal_year, period)`—or filter `is_primary_product == 1`—before summing area or tree counts.
* **Long/Sparse Stacking (`SEF` & `ENRD`):** Both BLGF datasets stack multiple source sheets vertically. Always filter by `source_sheet` (e.g., `Income` vs. `Expenditures` in SEF) before aggregating, and avoid blanket `.dropna()` calls.
* **Unit Scaling (`ARI`, `SRE`, PSA & BetterGov UACS Currency Scales):** `ARI` values are stored in raw nominal pesos despite `"In Php Million"` title headers, whereas `SRE` units vary across eras (`source_units`). In `national_edu_finance`, public budgets (`budget_*_k_php`) are in **thousands of PhP** while household education outlays (`fam_edu_exp_total_m_php`) are in **millions of PhP**. In `BetterGov_Open_Budget`, native DBM UACS columns (`*_thousand_php`) are in **thousands of PhP** (`₱'000`) while `*_php` columns express exact nominal pesos.
* **Structural Breaks & Granularity Caveats:** Account for the 2022 IRA-to-NTA transition (Mandanas-Garcia ruling), the 2025 `ARI` taxonomy expansion, the 2016–2017 K–12 Senior High School rollout, the 2019 DBM cash-budgeting shift (`Table 10.27`), the 2024 FLEMMS functional literacy methodological revision (`Tables 10.13–10.15`), `2026` partial-year crop releases (`Semester 1` / `Q1–Q3` only), and PREXC parent subtotal rows present in `2020` and `2023–2026` NEP JSON extracts (`open_budget_nep_vs_gaa_fpap_2020_2026`).

---

## ⚖️ Ethical and Responsible Use

* All data here is aggregated at the LGU, provincial, regional, or national level and represents public sector information.
* Interpret results responsibly and avoid making allegations of wrongdoing against specific individuals, schools, farmers, contractors, or LGUs.
* When building predictive or scoring tools (e.g., "Fiscal Stress", "Learning Poverty Risk", or "Corruption Vulnerability"), the **decision rules** (weights, thresholds, baselines) must be transparently published alongside the tool.
* Please see `ETHICAL_USE.md` for full guidelines.

---

## 📚 Sources & Citation

* **Dataset 1 (BLGF):** Derived from official publications of the **Bureau of Local Government Finance (BLGF)** via the eSRE, LIFT System, and ENRD Management Tool (`https://blgf.gov.ph/lgu-fiscal-data/`).
* **Dataset 2 (PSA Education):** Derived from the **Philippine Statistics Authority (PSA)** *Philippine Statistical Yearbook, Chapter 10: Education and Manpower Development* via OpenSTAT (`https://openstat.psa.gov.ph/PXWeb/pxweb/en/DB/DB__3S__C10/?tablelist=true`).
* **Dataset 3 (PSA Health):** Derived from the **Philippine Statistics Authority (PSA)** *Philippine Statistical Yearbook, Chapter 9: Vital, Health and Nutrition Statistics* via OpenSTAT (`https://openstat.psa.gov.ph/PXWeb/pxweb/en/DB/DB__3S__C09/?tablelist=true`).
* **Dataset 4 (PSA Poverty):** Derived from the **Philippine Statistics Authority (PSA)** *Official Poverty Statistics, Small Area Estimates (SAE), and Family Income and Expenditure Survey (FIES)* via OpenSTAT (`https://openstat.psa.gov.ph`).
* **Dataset 5 (PSA Environment):** Derived from the **Philippine Statistics Authority (PSA)** *Philippine Statistical Yearbook, Chapter 4: Environment and Natural Resources* and DENR OpenSTAT releases (`https://openstat.psa.gov.ph`).
* **Dataset 6 (PSA Agriculture & Crops):** Derived from the **Philippine Statistics Authority (PSA)** *OpenSTAT Crops Statistics Database* (`https://openstat.psa.gov.ph`).
* **Dataset 7 (BetterGov.PH):** Derived from **BetterGov.PH** (`https://bettergov.ph`, `CC0 1.0 Universal`), compiling public records from the Department of Public Works and Highways (`DPWH`), Sumbong sa Pangulo, the Commission on Elections (`COMELEC`), the Ateneo Policy Center Political Dynasties Dataset, the Department of Budget and Management (`DBM`), and the Commission on Audit (`COA` UACS).

---

## 📞 Contact

**UP-NCPAG / GRIT Labs**

For questions regarding the datasets or hackathon mechanics, please contact the ICARE 2026 Organizing Committee.
