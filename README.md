# TAAAP: Typhoon Alert and Adaptive Action Platform

*Tap to Check. Tap to Protect.*

**A pre-emptive decision-support tool. For a chosen or drawn storm, it ranks the Philippine regions in reach by that storm's risk to them, and turns the ranking into an action plan for 72, 48, 24 and 12 hours before impact.**

**Policy note:** *TAAAP SMART: Forecast-Triggered, Risk-Informed Targeting of Typhoon Preparedness Funds* ([PDF](docs/TAAAP_SMART_Policy_Note.pdf)). The figures below match it. The source material behind it is in [PAPER_BRIEF.md](PAPER_BRIEF.md).

## 1. Project Title and Overview

Philippine disaster funds are under-used and mostly spent after storms hit, and no tool tells planners where, and on what, to spend before a typhoon arrives. Local governments reported spending **49%** of their ₱166.6 billion disaster budgets in 2023–2025. Outside Quick Response Fund top-ups, only **2.6%** of identifiable national releases from 2020 to 2025 went to preparedness. The information that could guide earlier action, such as storm history, poverty, housing quality and past damage, is public, but it sits in separate files from separate agencies.

**TAAAP** brings that information together in two layers:

1. **Storm risk, for the storm in front of you.** For a chosen or user-drawn storm, TAAAP shows the regions in reach, when the storm arrives, the simulated wind and rain, and the most similar of 501 past storms. It then ranks the regions by that storm's risk and triages each one as *Act now*, *Prepare* or *Monitor*.
2. **Long-run risk, as background.** Each region also has a **risk score from 0 to 100** for 2006–2025. The factors behind it show what each region may need, and they set the actions in the action plan.

**What it can and cannot do yet.** So far, TAAAP has been demonstrated only on **fictional storms** (Typhoon Amihan and Typhoon Bagwis) and on storms users draw. It has **no live PAGASA or JTWC forecast feed**. Its storm scores have **not been back-tested** against recorded damage. It **does not yet estimate service needs** such as evacuees, food, water or hospital capacity. It can say where and when to act, but not how much each service needs.

| If a region scores high in | It means | Needs to look at first |
|---|---|---|
| **Hazard** | Storms are frequent or strong, with heavy rain or surge-prone land | Warning systems, evacuation routes, coastal and flood protection |
| **Exposure** | Many families live near typhoon paths | Evacuation space, relief supplies, transport |
| **Vulnerability** | Many families are poor or live in weak housing | Safer housing, cash and livelihood support |
| **Past damage** | Storms have destroyed a large share of homes | Rebuilding to stronger standards, shelter assistance |

TAAAP is built around three decisions, which its first screen asks you to pick from:

| Decision | When | Where in the app |
|---|---|---|
| **A storm is coming: where do we prepare first, and for what?** | Before landfall | Every page except *Disaster funds* follows one simulated storm, chosen in the *Planning for* bar under the header (Typhoon Amihan, Typhoon Bagwis or your custom storm). *Action plan*, *Priorities*, *Region profiles* and the *Executive summary* rank regions by that storm's risk to them, the same score the map shows when the storm is played |
| **Who must act, on what, and by when?** | Before landfall | *Action plan*: what to do by when (72/48/24/12 h windows counted back from impact) and who leads, plus what each region at risk needs because of who lives there. Also the *Act* tab of a simulated or custom storm, which follows the playback clock |
| **Where does money lag behind risk?** | Budget season | *Disaster funds*: regions with moderate or high priority and funds per family in the lowest third, with the recommended response |

The guidance is advisory and built by stated rules from the model's own outputs (`python -m risk.decision`, served at `/api/decision`). It supports, and does not replace, decisions by the NDRRMC, OCD, regional councils and local governments.

With the app, you can also:

- See every region's priority class on a 3D map
- Open a region to see which factors and figures drive its score
- Replay 945 tropical cyclones from 1980 to 2025, with their path, strength and, where recorded, size
- Compare local disaster fund budgets per family with priority, for each year from 2018 to 2025
- Compare up to three regions side by side before deciding where stock, teams or funds go first
- Print a one-page decision brief (decisions requested, lead agencies, approve / revise boxes) or save it as a PDF, and export the action plan or rankings as CSV

A 4-minute walkthrough of every page is in [`demo/TAAAP-demo.mp4`](demo/TAAAP-demo.mp4).

### A tour of the app

| Page | What you see |
|---|---|
| **Action plan** (`#/plan`) | For the storm in the *Planning for* bar: 1. who is at most risk (regions ranked by storm risk, with when the storm reaches them and how far it moves each region from its long-run rank); 2. what to do, by when (each action listed once, with its regions and deadlines); 3. what each region at risk needs (its driver-based actions). Filter by agency, download the tasks as CSV, or print. |
| **3D priority map** (`#/`) | The 18 regions in their priority-class colours on a 3D map of the Philippines. A small key in the corner shows how many regions are in each class. Hover a region for its score, or click it for a card with its rank, class, what to do there (tier, confidence and first two actions), the four factors and its local disaster funds, plus how close the storm came if one is playing. You can zoom in and out, reset the view and turn the terrain contours on or off. |
| **Cyclone replay and simulation** (`#/storm/<id>`) | Play a simulated storm (Typhoon Amihan or Typhoon Bagwis, both marked HYPOTHETICAL), draw your own *Custom storm*, or search for any of the 945 past storms. A simulated or custom storm shows its forecast track and cone, simulated rain, storm risk, an *Act* tab with the 72/48/24/12 h windows, and a *Past storms* tab with the most similar past storms. Every storm shows its track with the 34-, 50- and 64-knot wind rings. The regions within 100 km light up as the storm moves. The controls shrink to a small bar at the bottom so the map stays clear. Pick play or pause, a speed of 1×, 2× or 4×, or drag the timeline. |
| **Priorities** (`#/priorities`) | Regions ranked by the selected storm's risk, with the wind felt, hours at storm force, similar past storms that hit each region and the people at risk. The model's long-run (2006–2025) priority ranking, with its factor scores and checks, is folded underneath as background. Both export as CSV. |
| **Region profiles** (`#/area/<code>`) | First, what the selected storm means for the region: its risk level, rank and the four parts behind it, then what to prepare. Below, as background: a gauge of the region's risk score with the class bands, and its place among all regions. A stacked bar shows how much each factor adds to the score, and the eight indicators are compared with the median region. There is also a chart of local disaster funds per family by year, and the storms that crossed the region, by year and strength, with the six strongest listed. |
| **Disaster funds** (`#/funding`) | Local disaster funds per family next to priority, for each fiscal year from 2018 to 2025, with the backend's flags. |
| **Executive summary** (`#/summary`) | A one-page brief for the selected storm to print or save as a PDF: the regions at high risk, decisions requested, the ranking by storm risk with funds per family, and a map coloured by storm risk. |
| **Method & limits** (`#/method`) | The method shown as diagrams: the four steps, the factor and indicator weights, the class bands, and how much each region's rank changes across the 42 tested versions of the model. There is also a chart of how strongly the indicators are related, the result of the recalculation check, and what was left out and why. |

Every number on screen comes from the backend, or is calculated in the browser from backend files. If the backend doesn't respond, the page says so and leaves the space empty, rather than showing made-up figures. The interface uses frosted-glass cards and applies common UI/UX principles (such as Hick's, Fitts's and Jakob's laws), noted in the code comments.

**On phones** (720 px wide and below), the storm panel and region card become bottom sheets you pull up. Picking a storm zooms out to fit its whole track. The page tabs fold into a menu, tables become cards, and nothing scrolls sideways at 360 px. On the landing page, the three decision cards fold into a dropdown.

The app does not yet show spending rates, trust fund balances, national releases, city and municipal scores, or live forecasts. The spending and national release figures in this README come from our separate analysis (`python -m risk.policy_figures`).

> **What the scores are not.** They are not weather forecasts or probabilities. The long-run score compares regions using past and current data. The storm scores show what the app would do with a forecast, on simulated storms. During a real storm, follow PAGASA and your local disaster office.

**Where we want to take it.** The next steps are a live forecast input, service-need estimates, municipal-level data and back-testing. See [Next steps: from simulation to real forecasts](#next-steps-from-simulation-to-real-forecasts).

## 2. Team Members

**Team:** Justice League | **Track:** Student

<!-- TODO: add team members and faculty adviser -->
- [Name] — [Role / Degree Program or Affiliation]

## 3. Policy Overview

**Context.** The problem is how disaster funds are used, not only how much exists.

- **Funds go unspent, and the spending that happens is reactive.** The Commission on Audit has long reported that disaster funds are under-used, which it links to reactive spending and to officials' fear of disallowance (Oxfam Pilipinas, 2023).
- **Local governments wait for a disaster.** In Virac (Catanduanes) and Dolores (Eastern Samar), they tended to spend the 30% Quick Response Fund once disaster struck, rather than the 70% preparedness part, which needs no state-of-calamity declaration. Their DRRM programmes also diverged from the needs communities expressed.
- **Use of local disaster funds has stayed low.** BLGF data show LDRRMF use of 41% in 2018 to 66% in 2020 (BLGF, n.d.).
- **Plans don't turn into spending.** A study of 12 barangays found incomplete records, unclear reporting guidance, and plans that did not turn into spending, though its results describe those sites only (Oxfam Pilipinas & UP Resilience Institute, n.d.).

Typhoons also don't affect every region equally, and local disaster budgets are tied to each local government's revenue, not its risk. The legal tools to act earlier exist (see below). What is missing is a way to turn a forecast into a decision about **which regions, which services, and by when**. We ask three questions:

1. Which regions face the greatest risk from a specific approaching storm?
2. Are disaster funds reaching preparedness?
3. Can a decision-support tool direct funds to the right regions and services before landfall?

**Legal basis**

| Law | Why it matters here |
|---|---|
| **RA 10121** (2010), Philippine Disaster Risk Reduction and Management Act | Local governments set aside at least 5% of estimated regular revenue as the Local Disaster Risk Reduction and Management Fund (LDRRMF), 30% of it as a Quick Response Fund. Unspent money goes to a special trust fund for up to five years (Sec. 21). The national fund may also pay for preparedness (Sec. 22) |
| **RA 12076** (2024), Ligtas Pinoy Centers Act | Evacuation centres for every city and municipality, with a priority list that considers exposure, vulnerability and coping capacity (Sec. 3 and 8) |
| **RA 12287** (2025), Declaration of State of Imminent Disaster Act | Action before a disaster strikes, based on a pre-disaster risk assessment that considers local risk profiles (Sec. 5 and 6). Local trust funds may pay for early action (Sec. 10) |

We read the laws themselves, not their implementing rules.

**Who it is for**

- **Planning and response:** National Disaster Risk Reduction and Management Council (NDRRMC), Office of Civil Defense (OCD), regional councils, Department of Social Welfare and Development (DSWD), Department of Public Works and Highways (DPWH), Department of Human Settlements and Urban Development (DHSUD)
- **Funds and oversight:** Department of Budget and Management (DBM), Bureau of Local Government Finance (BLGF), Department of the Interior and Local Government (DILG), Commission on Audit (COA)
- **Data:** Philippine Atmospheric, Geophysical and Astronomical Services Administration (PAGASA), Philippine Statistics Authority (PSA)
- **Local governments and the public**

**Why it matters for accountability.** Seeing risk, budgets and reported spending together lets the public ask whether disaster money is used where and when it can do the most good. TAAAP supports government decisions. It does not replace them, and it does not calculate how much money a region needs.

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
| | A2 Strongest storm | 30% | Highest 10-minute wind at a storm's centre while within 100 km, 2006–2025 |
| | A3 Extreme rainfall | 25% | 24-hour rainfall, averaged over each municipality's 3 wettest storms, from selected storms of 2006–2020 |
| | A4 Storm surge zone | 25% | Share of mapped land with medium or high surge hazard in the worst-case scenario |
| **B. Exposure** (25) | B1 Families near typhoons | 100% | Families within 50 km of a typhoon's centre in an average year |
| **C. Vulnerability** (20) | C1 Poverty | 50% | Share of families who are poor, 2023 |
| | C2 Weak housing | 50% | Share of homes with a light or salvaged roof or wall |
| **D. Past damage** (15) | D1 Houses destroyed | 100% | Houses destroyed by selected storms, per 1,000 homes, 2006–2024 |

The points show how much each factor counts. We chose them as a judgement, with hazard and exposure counting most, and then tested how much the results depend on them (see [How we checked it](#how-we-checked-it)).

**What we left out.** Flood maps were processed but are not in the score. We also considered preparedness (evacuation centres, responders, equipment), infrastructure damage and economic losses. We found no usable regional data for them, so we removed them rather than guess. **Funding never affects the score.** It is only shown beside it.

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

### Why this formula

We adapted the standard hazard, exposure and vulnerability framework to the Philippine data available. It is not an official formula.

| Part | Basis |
|---|---|
| Hazard, exposure and vulnerability | UNDRR (n.d.) and the IPCC (2020) describe risk in these terms. UNDRR also includes capacity, which we could not measure |
| Ranking regions on each indicator | Described in the OECD and JRC handbook (2008), and also used in the CDC Social Vulnerability Index (2022). The trade-off is that ranks hide how large the differences are |
| Weighted average within a factor | Used by Wannewitz et al. (2016) in a risk index for Philippine municipalities |
| Factor points, class cutoffs, adding the factors and including past damage | **Our own choices.** Some indexes, such as INFORM, multiply instead of add. We add because a 0 here means lowest among the regions, not zero risk |

Full citations are in [Data Source(s)](#basis-for-the-method).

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

**Wind speed (A2 and B1).** The storm data gives 1-minute winds. We multiply them by 0.93 to estimate 10-minute winds, and count a storm as a typhoon from 64 knots. The Typhoon Committee (2011) gives 0.93 for storms at sea and lower factors near and over land. We use 0.93 everywhere, so winds over land may be overstated.

### Missing data

- A missing indicator is left out, not scored as zero. Its factor is still scored if at least 75% of the factor's weight has data.
- A region needs all four factors to get a score. **NIR has no score or class** because its housing and damage data cover only Siquijor. Its score could be anywhere from about 27 to 66.
- Storm surge doesn't apply to the landlocked Cordillera region (CAR), so its hazard score uses the other three indicators.

### Storm risk: scoring a specific storm

The long-run score above describes 2006–2025. For a specific storm, TAAAP adds **two storm scores**. Neither one changes the long-run score.

**1. Storm-level risk (0–100)**, the sum of five parts ([`risk/simulation.py`](risk/simulation.py), `WEIGHTS`):

| Part | Points | Measure |
|---|---:|---|
| Forecast intensity near land | 30 | Peak centre wind within 100 km of land (62 km/h scores 0, 280 km/h scores 100) |
| Similar past storms | 25 | What the 10 most similar past storms did over land, weighted by similarity² |
| Exposure and vulnerability | 25 | Factors B and C of the regions in reach, weighted by how close the centre passes |
| Regions in reach | 10 | Regions within 100 km of the track, weighted by closeness (6 or more scores 100) |
| Hours of exposure | 10 | Hours with land within 100 km of the centre (36 h or more scores 100) |

Levels: Very high 75+, High 50–75, Moderate 25–50, Low below 25.

**2. Per-region storm risk (0–100)**, computed in the browser when a storm plays ([`frontend/src/sim/regionRisk.ts`](frontend/src/sim/regionRisk.ts)):

$$
\text{hazard} = 0.5 \times \text{felt wind} + 0.2 \times \text{hours at storm force} + 0.3 \times \text{similar past storms}
$$

$$
\text{score} = \text{hazard} \times \left(0.6 + 0.4 \times \frac{25B + 20C}{45 \times 100}\right)
$$

The vulnerability adjustment runs from 0.6 to 1.0, so a region the storm does not reach scores 0, however vulnerable it is. Levels: Very high 60+, High 40–60, Moderate 20–40, Low below 20. Regions are triaged as **Act now** (Very high or High), **Prepare** (Moderate) or **Monitor** (Low) (`STORM_TIERS` in [`risk/decision.py`](risk/decision.py)).

**Similar past storms.** Each storm is compared with the 501 past storms (1980–2025) that came within 100 km of a region. Storms are matched on path (50%), forward speed (20%) and intensity (30%).

**The forecast is generated by stated rules, not a weather model:**

- a smooth track through set waypoints, at a constant forward speed;
- a set intensity history, with wind decay over land (Kaplan & DeMaria, 1995);
- pressure from wind (Atkinson & Holliday, 1977);
- a forecast cone that grows from 30 km to 400 km over 5 days;
- a simple rainfall profile from the wind (R-CLIPER; Tuleya et al., 2007). The rainfall is simulated, not observed.

**What has and has not been tested.** The storm scores have only internal-logic tests, for example that a stronger storm never scores lower and that a faster storm reaches land sooner ([`tests/test_simulation.py`](tests/test_simulation.py)). They have **not been back-tested** against recorded damage. Their weights are judgement calls without a sensitivity analysis, and the simulated storms are fictional.

### How we checked it

- **Recalculation:** a separate script recalculates every score from the published indicator values, and the results match.
- **Sensitivity:** we tested 42 other versions of the model, changing weights, scaling and definitions, and removing indicators and whole factors. Bicol and Eastern Visayas were the top two in all 42. Classes are less stable: 14 of the 17 scored regions changed class in at least one version.
- **Source checks:** we compared the Red Cross 510 data with other sources where we could, and rejected the columns that failed. We had no second source for its rainfall data.

These checks test the long-run score's calculation and how stable its ranking is. They do not show that the score predicts future damage. The storm scores have not had these checks (see above).

### How we analyzed disaster funds

This analysis is separate from the score.

- **Local funds (LDRRMF):** reported spending divided by budget, 2023–2025. We left out records with a zero budget and one likely encoding error.
- **National releases (NDRRMF):** we read the stated purpose of 203 releases from 2020 to 2025 and tagged each one as preparedness, response or recovery. The tags are our own reading, not DBM's, and are listed in [`ndrrmf_release_tags.csv`](data/reference/ndrrmf_release_tags.csv).

Full details of the model are in [docs/TYPHOON_RISK_MODEL.md](docs/TYPHOON_RISK_MODEL.md).

## 6. Insights and Analyses

This section has our main findings and policy recommendations, as in our policy note, [*TAAAP SMART*](docs/TAAAP_SMART_Policy_Note.pdf). Findings 1 and 2 are historical evidence. Findings 3 to 5 come from running TAAAP on two fictional storms. They show what the tool produces, not predictions of a real storm. The earlier [policy brief](POLICY_BRIEF.md) covers the long-run risk score and funds in more detail.

### What we found

#### A. Historical evidence: funds are under-used and reactive

1. **Local governments spent under half of their disaster budgets.** Of ₱166.6 billion budgeted in 2023–2025, ₱81.6 billion was reported spent (Table 1). Of 1,723 local governments, 396 (23%) spent less than half of their 70% part. Unspent funds can be carried over through trust funds and are not necessarily misused, but they raise questions about readiness to carry out preparedness.
2. **National releases are mostly for recovery.** DBM recorded ₱105.1 billion in releases for 2020–2025. Excluding ₱61.3 billion in Quick Response Fund top-ups, only 2.6% of the remaining ₱43.8 billion was classified as preparedness.

**Table 1. Disaster fund use and classification**

| Item | Amount | Share |
|---|---:|---:|
| LDRRMF 70% part, 2023–2025: spent of budget | ₱64.9B of ₱117.4B | 55% |
| LDRRMF 30% Quick Response Fund: spent of budget | ₱16.7B of ₱49.2B | 34% |
| All LDRRMF: spent of budget | ₱81.6B of ₱166.6B | 49% |
| National releases 2020–2025 (excluding QRF top-ups): recovery | ₱30.8B | 70% |
| Response | ₱7.0B | 16% |
| Response and recovery | ₱1.9B | 4% |
| **Preparedness** | **₱1.2B** | **2.6%** |
| Not stated | ₱3.0B | 7% |

*Sources: BLGF LDRRMF data and DBM NDRRMF status reports, with the release purposes tagged by us. 2025 local figures are preliminary. The 2020, 2022 and 2025 DBM reports end in November. Shares may not add up to 100% because of rounding.*

#### B. Pre-emptive demonstration: ranking regions for a specific storm

We ran TAAAP on two fictional storms, Amihan and Bagwis, each at three forward speeds and three intensities. That gives 18 scenarios, each compared with 501 past storms ([`data/ui/simulation/index.json`](data/ui/simulation/index.json)).

3. **Storm-level risk responds sensibly to intensity and speed.** Scenario scores range from 36.7 to 75.7. A super typhoon Amihan scores 71.1 when fast and 75.7 when slow, because a slower storm keeps land within reach longer.
4. **A storm-specific ranking shows where to act first.** In the Amihan scenario at moderate speed and super typhoon strength, the storm risk is 75.3 (Very high). Landfall is in Eastern Visayas about 40 hours after the advisory, at 231 km/h, and land is within 100 km for 41.2 hours (Table 2). The most similar past storms are Betty 1987 (similarity 93.6), Durian–Reming 2006 (81.5) and Nock-Ten–Nina 2016 (81.2). By contrast, Bagwis at typhoon strength scores 47.0 (Moderate). It directly hits Cagayan Valley, Central Luzon, CAR and Ilocos, while CALABARZON is only inside the forecast cone. Priorities therefore follow where each storm actually goes, not a fixed list of regions.
5. **Service needs are not yet estimated.** The app gives planning figures only. For example, Bicol has 1.38 million families (PSA 2023), 279,220 of them poor and 384,056 living near typhoon centres in an average year. These figures size preparation, but they do not forecast how many people a storm will affect. Needs for evacuation space, food, water and hospitals are not yet computed, so the tool can say where and when to act, but not how much each service needs.

**Table 2. Amihan, moderate speed, super typhoon (simulated)**

| Region | Exposure | Hours after T0 | Max centre wind (km/h) | Simulated rain (mm) |
|---|---|---:|---:|---:|
| Eastern Visayas | Direct hit | 33.5 | 235 | 290 |
| Bicol | Direct hit | 41.2 | 210 | 268 |
| CALABARZON | Within 100 km | 49.8 | 168 | 286 |
| MIMAROPA | Direct hit | 50.2 | 168 | 305 |
| NCR | Within 100 km | 63.0 | 152 | 111 |
| Central Luzon | Within 100 km | 65.0 | 152 | 130 |

*Hypothetical simulation ([`amihan-moderate-sty.json`](data/ui/simulation/amihan-moderate-sty.json)). Rainfall is simulated from wind, not observed.*

### Background: long-run regional risk, 2006–2025

The long-run score sets each region's background actions and the exposure and vulnerability used in the storm scores.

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

A 0 means the lowest among the regions compared, not zero risk. The scores combine storm history for 2006–2025 (the 206 tropical cyclones that passed within 100 km of a region), rainfall and housing damage from selected storms, and conditions on the ground (surge zones, poverty and housing quality). They do not predict where the next cyclone will go.

- **Bicol (76.0) and Eastern Visayas (75.1) are the two highest.** They were the top two in all 42 versions of the model we tested.
- **Regions with similar scores can need different things.** CALABARZON (58.4) has the most families near typhoon paths, while Western Visayas (56.3) stands out for past housing damage.
- **A low score can hide high vulnerability.** BARMM (97.1) and Zamboanga Peninsula (96.9) have the highest vulnerability scores.
- **Local disaster funds do not follow risk.** In 2025, the rank correlation between funds per family and risk score was 0.05. CALABARZON and Central Luzon were in the lowest third for funds per family every year from 2018 to 2025.

### Policy recommendations

The six actions below aim at one goal: deciding before landfall which regions get funds, and which services those funds buy.

| # | Recommendation | Lead agencies | Based on |
|---:|---|---|---|
| | **Pillar 1. Forecast-triggered risk assessment** | | |
| 1 | **Pilot TAAAP risk profiles in pre-disaster assessments** under RA 12287, starting in Bicol and Eastern Visayas. Connect official forecasts so the storm ranking runs on real advisories, and test it on past storms first | NDRRMC, OCD, PAGASA | Findings 3–4 |
| 2 | **Build the service-need data the score lacks:** municipal data on evacuation capacity, health access, food and water, so need can be estimated for each service and region, not only ranked | OCD, DSWD, DOH, PSA | Finding 5 |
| | **Pillar 2. Risk-informed allocation** | | |
| 3 | **Convert unspent LDRRMF balances into ready-to-activate early action plans**, with interventions, beneficiaries, costs, prequalified suppliers and forecast triggers. Issue guidance that addresses fear of disallowance, which Oxfam and COA identify as a driver of reactive spending. Give technical help first to high-risk local governments with low use of the 70% part | LGUs, DILG, OCD | Finding 1 |
| 4 | **Direct funds by risk driver and service:** for example, evacuation and relief logistics where exposure is high, housing support where weak housing drives risk, and anticipatory cash where poverty does | NDRRMC, DPWH, DHSUD, DSWD | Findings 4–5 |
| | **Pillar 3. Validation and transparency** | | |
| 5 | **Validate before relying on the scores:** back-test storm risk against recorded damage for past typhoons, run sensitivity tests on the storm weights, and add uncertainty ranges. Until then, outputs are decision aids, never allocation formulas | Academic partners, PAGASA, OCD | Methodology |
| 6 | **Standardize fund reporting:** publish LDRRMF balances, spending, reasons for unspent funds, and release classification by hazard, location, date, purpose and phase, in machine-readable form, with technical help before penalties | BLGF, DILG, COA, DBM | Findings 1–2 |

**Proposed roadmap**

| Phase | Activities | Agencies |
|---|---|---|
| **0–6 months** | Validate the risk-score math; back-test storm scores on past typhoons; add a live forecast input; pilot in Bicol and Eastern Visayas; identify local governments with low fund use; draft early action plan templates | NDRRMC, OCD, PAGASA, DILG, LGUs |
| **6–12 months** | Add public-service factors (evacuation capacity, health access, food, water) to the score to determine need; add uncertainty ranges; integrate into pre-disaster assessments; standardize fund reporting and release classification | NDRRMC, DOH, DSWD, BLGF, DBM, COA |
| **12–24 months** | Expand to all regions and to municipal level; link forecast triggers to pre-approved funds and services | NDRRMC, PAGASA, OCD, PSA, LGUs |

**Monitoring indicators**

| Measure | Today | Desired direction |
|---|---|---|
| Use of the 70% part of the LDRRMF, with reasons for unspent balances | 55% (2023–2025), reasons not reported | Up, with reasons given |
| Local governments spending under half of the 70% part | 396 of 1,723 | Down |
| Share of national releases classified as preparedness (excluding QRF top-ups) | 2.6% (2020–2025) | Up |
| Storms back-tested, and the validation error | None | Up, with the error reported |
| Coverage of service-need data | Not in TAAAP yet | Up |
| Risk profiles adopted in assessments and local plans | Not yet tracked | Up |

**Sustainable Development Goals supported:** SDG 11 (Sustainable Cities and Communities), SDG 13 (Climate Action), SDG 16 (Peace, Justice and Strong Institutions) and SDG 17 (Partnerships for the Goals).

### Limits to keep in mind

**Storm scores**

- **The demonstration storms are fictional.** Amihan and Bagwis do not exist, and the app has no live PAGASA or JTWC feed, so it has not forecast a real storm.
- **The forecast and rainfall are simulated** by stated rules, not by a weather model.
- **The storm scores are untested against past events.** They have not been back-tested, their weights and thresholds are judgement calls without sensitivity analysis, and they have no uncertainty ranges.
- **Service needs are not sized.** The planning figures are not forecasts of people affected.

**Long-run score and funds**

- **Past damage is the weakest factor.** Many municipality records in the 2006–2020 data have no damage reported, so damage may be understated. Reporting is especially thin in Zamboanga Peninsula, SOCCSKSARGEN and NCR.
- **Some major storms are missing from past damage:** Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms. They still count in storm frequency, strength and exposure.
- **Preparedness is not measured.** The score does not show how ready a region is.
- **Classes can change with the method.** With a different scaling method, both High Priority regions became Moderate, though they stayed in the top two.
- **Unspent funds are not necessarily misused or lost.** They can move to a trust fund and be used later, and our data does not show those balances. Local figures are self-reported, and 2025 is preliminary.
- **Preparedness is also funded elsewhere,** such as through regular agency budgets, which we did not analyze.
- **Most 2025 storm tracks are provisional** and may be revised by the source.
- **Regional scores hide local differences.** A low-scoring region can still have high-risk towns.

### Next steps: from simulation to real forecasts

TAAAP already shows what it would do with a forecast: the regions in reach, arrival times, similar past storms, a storm risk ranking and a timed action plan. To use it on a real storm, it needs four things:

1. **A live forecast input.** Connect official PAGASA advisories (track, intensity, size and rainfall), so the ranking runs on real forecasts. The publicly available PAGASA data we could access had no machine-readable live feed, and the hackathon rules don't allow intrusive scraping. We chose not to present simulated forecasts as real.
2. **Service-need estimates.** Add data on evacuation capacity, health access, food and water, so TAAAP can estimate how much each service needs, not only where.
3. **Municipal-level data,** so that high-risk towns in low-scoring regions show up.
4. **Back-testing.** Compare storm risk with recorded damage for past typhoons, test the storm weights, and show uncertainty ranges before anyone relies on the scores.

**How it could help governments and policymakers prepare a region:**

| Area | How a forecast-driven score could help |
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
git clone https://github.com/gdl2250419/icare2026-justiceleague-t.a.a.p..git taaap
cd taaap
```

**2. Install the web app's packages** (once)

```bash
npm --prefix frontend install
```

**3. Start it**

```bash
npm run dev
```

**4. Open <http://localhost:5173>** in your browser. To stop the app, press `Ctrl+C` in the terminal.

### Present it live with a public link

To let an audience open the app on their own phones or laptops while you present, install the tunnel tool once (`winget install Cloudflare.cloudflared`), then run from the repo root:

```bash
npm run present
```

This builds the app, starts the backend and front end, and prints a public `https://<random>.trycloudflare.com` link to share. The link stops working when you close the window or the laptop goes offline, and it is different each time you run the command. To start faster when nothing has changed, use `npm run present -- --no-build`.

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
python -m risk.simulation   # rebuild the hypothetical storms Amihan and Bagwis (after risk.run)
python -m risk.decision     # rebuild the decision guidance: actions, lead agencies, storm windows (after risk.run)
npm test               # run every check
```

**Hypothetical storms.** In the cyclone simulation, the storm picker has an *Upcoming storms* group with two fictional storms, both labelled HYPOTHETICAL SIMULATION: Typhoon Amihan (SIM-AMIHAN), which intensifies rapidly before landfall in Eastern Visayas and crosses Bicol, and Typhoon Bagwis (SIM-BAGWIS), which peaks a day out and weakens slightly before crossing Northern and Central Luzon. (Amihan is also the Filipino name of the northeast monsoon; here it only names a made-up storm.) They show what the app could do with a live PAGASA forecast feed, which it does not have: a forecast track and cone, intensity, wind, pressure, simulated rainfall, the regions in reach with their backend priority class and score, and a 0–100 risk score built from the 501 past storms that came within 100 km of a region. Each storm has a preset forward speed and peak intensity (Amihan: 20 km/h, super typhoon; Bagwis: 20 km/h, typhoon), shown as fixed labels like its track. The app loads that scenario (`/api/simulation/<storm>-<speed>-<intensity>`); the backend still writes all 18 speed × intensity combinations, which the tests use to check the model. A third entry, *Custom storm*, lets you plot a track on the map (or type coordinates) and set its peak wind, forward speed, size and rain; it is built in the browser with the same rules, and its *Past storms* tab matches it against the same 501 past storms with the backend's similarity rule (`/api/simulation/analogs`, historical data); it has no risk score. There are two ways to plot the track. With *Click points*, a ghost dot follows the pointer and each click adds a point exactly under it. With *Draw course*, you hold and drag along the path the storm will take; the drawn line is simplified to at most 8 points that keep its turns, and it replaces the current track. Any plotted point can be dragged to a new place, and the track passes through every point. Rainfall is never observed data: it comes from the R-CLIPER rain-rate profile (Tuleya et al. 2007) and is only drawn for simulated storms, in four levels (light < 2.5, moderate 2.5–7.5, heavy 7.5–15, extreme ≥ 15 mm/h). The map's layer switches (trajectory, projected path, intensity, wind rings, wind speed, wind direction, rainfall, affected regions) also work on past storms, except rainfall; wind speed and direction are modelled from each storm file's wind, size, heading and speed. The timeline marks T0, T+6, T+12, T+24, T+48 and T+72 h. Each storm panel opens on an *Act* tab: for every region within 100 km it counts back 72, 48, 24 and 12 h from when the centre first comes within 100 km, lists the actions due in each window with their lead agencies (pre-positioning relief, opening evacuation centres, anticipatory cash for poor families, pre-emptive evacuation of light-material homes, surge zones and flood areas, class and sea-travel suspensions), and marks each window open now, next, later or closed at the playback time. Actions depend on the region (poverty, weak housing and surge flags from the model) and on the storm (direct hit, heavy rain). When an advisory comes too late for the earliest windows, the panel says so. The tab opens with one decision card: the next region reached, what to do now, a short-warning note when deadlines have already passed, the regions hit hardest, and a link to the action plan ranked for that storm. **Storm risk** per region (0–100) is the map's *Region risk* (`frontend/src/sim/regionRisk.ts`): hazard = 50% the strongest wind the region feels, 20% hours at storm force (89 km/h or more) and 30% what the most similar past storms did there; score = hazard × (0.6 + 0.4 × the region's exposure and vulnerability, model factors B and C). Levels: Very high 60+, High 40–60, Moderate 20–40, Low. The action plan triages by it (`STORM_TIERS` in `risk/decision.py`: Very high or High act now, Moderate prepare, Low monitor). Historical storms (`data/ui/storms`), simulated storms (`data/ui/simulation`) and any future real forecast are kept apart; the simulation reads the backend's priority results and never changes them. The weights are in `risk/simulation.py`.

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
| `docs/` | Method notes, data dictionaries and the policy note ([PDF](docs/TAAAP_SMART_Policy_Note.pdf)) |
| `demo/` | The recorded walkthrough of the app |
| `tests/` | Automated tests |

## 8. Data Source(s)

### Provided by the hackathon

From the [ICARE 2026 Open Data Repository](https://github.com/ncpag-gritlabs-upd/ICARE-2026-Policy-Hackathon):

| Dataset | Used for | File |
|---|---|---|
| Philippine Statistics Authority (PSA), poverty incidence, 2018–2023 | Poverty (C1); number of families (B1 and funds per family) | [`subnational_poverty_incidence_2018_2023`](data/PSA/Poverty/Poverty_Thresholds_Incidence/) |
| PSA, number of poor families, 2018–2023 | Number of families (B1 and funds per family) | [`subnational_poverty_magnitudes_2018_2023`](data/PSA/Poverty/Poverty_Magnitudes/) |
| Bureau of Local Government Finance (BLGF), Local Disaster Risk Reduction and Management Fund, 2018–2025 | Funding comparison and spending analysis only, not the score. 2025 figures are preliminary | [`lgu_ldrrmf_2018_2025`](data/LGF/LDRRMF/) |

- ICARE 2026 Policy Hackathon – UP-NCPAG GRIT Labs. (2026). *LGU Local Disaster Risk Reduction and Management Fund (LDRRMF) Panel Dataset, 2018–2025* [Data set]. Derived from the Bureau of Local Government Finance (BLGF) LIFT System. https://blgf.gov.ph/lgu-fiscal-data/
- ICARE 2026 Policy Hackathon – UP-NCPAG GRIT Labs. (2026). *Subnational Poverty and Subsistence Magnitudes Panel Dataset (2018, 2021, 2023)* [Data set]. Derived from the Philippine Statistics Authority (PSA) Full Year Official Poverty Statistics. https://psa.gov.ph/statistics/poverty
- ICARE 2026 Policy Hackathon – UP-NCPAG GRIT Labs. (2026). *Subnational Poverty Thresholds and Incidence Panel Dataset (2018, 2021, 2023)* [Data set]. Derived from the Philippine Statistics Authority (PSA) Full Year Official Poverty Statistics. https://psa.gov.ph/statistics/poverty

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

**Budget analysis and checks only, not in the score**

- Netherlands Red Cross 510. (2022). *The Philippines – Typhoon impact data 2014–2020* [Data set]. Humanitarian Data Exchange. https://data.humdata.org/dataset/philippines-typhoon-impact-data-2014-2020 (CC BY)
- Department of Budget and Management. (2020–2025). *Status of National Disaster Risk Reduction and Management Fund (NDRRMF)* [Reports]. https://www.dbm.gov.ph

### Basis for the method

**Risk formula**

- Centers for Disease Control and Prevention. (2022). *CDC SVI 2018 documentation*. https://www.atsdr.cdc.gov/place-health/media/pdfs/2024/08/SVI2018Documentation_01192022_1.pdf
- European Commission, Joint Research Centre. (n.d.). *INFORM Risk methodology*. https://drmkc.jrc.ec.europa.eu/inform-index/INFORM-Risk/Methodology
- Intergovernmental Panel on Climate Change. (2020). *The concept of risk in the IPCC Sixth Assessment Report: A summary of cross-Working Group discussions*. https://www.ipcc.ch/site/assets/uploads/2021/02/Risk-guidance-FINAL_15Feb2021.pdf
- Organisation for Economic Co-operation and Development & Joint Research Centre. (2008). *Handbook on constructing composite indicators: Methodology and user guide*. OECD Publishing. https://doi.org/10.1787/9789264043466-en
- United Nations Office for Disaster Risk Reduction. (n.d.). *Disaster risk*. https://www.undrr.org/terminology/disaster-risk
- Wannewitz, S., Hagenlocher, M., & Garschagen, M. (2016). Development and validation of a sub-national multi-hazard risk index for the Philippines. *GI_Forum, 1*, 133–140. https://doi.org/10.1553/giscience2016_01_s133
- Yonson, R., Noy, I., & Gaillard, J. C. (2018). The measurement of disaster risk: An example from tropical cyclones in the Philippines. *Review of Development Economics, 22*(2), 736–765. https://doi.org/10.1111/rode.12365 (related Philippine study)

**Storm simulation**

- Atkinson, G. D., & Holliday, C. R. (1977). Tropical cyclone minimum sea level pressure/maximum sustained wind relationship for the western North Pacific. *Monthly Weather Review, 105*(4), 421–427.
- Kaplan, J., & DeMaria, M. (1995). A simple empirical model for predicting the decay of tropical cyclone winds after landfall. *Journal of Applied Meteorology, 34*, 2499–2512.
- Tuleya, R. E., DeMaria, M., & Kuligowski, R. J. (2007). Evaluation of GFDL and simple statistical model rainfall forecasts for U.S. landfalling tropical storms. *Weather and Forecasting, 22*, 56–70.

**Storm strength**

- ESCAP/WMO Typhoon Committee. (2011). *Report on amendments to the Typhoon Committee Operational Manual* (WRD/TC.43/5.1 Add. 1). https://www.typhooncommittee.org/43rd/docs/item5/item%205.1_Add.1_TOM_Amendments.pdf
- Philippine Atmospheric, Geophysical and Astronomical Services Administration. (n.d.). *About tropical cyclones*. https://www.pagasa.dost.gov.ph/information/about-tropical-cyclone (storm categories)

### Research on disaster fund use

- Bureau of Local Government Finance. (n.d.). *LDRRMF FY2018 to FY2022* [Presentation, PIDS Webinar on the Philippines' bottom-up approach to DRRM]. Department of Finance.
- Oxfam Pilipinas. (2023). *Local Disaster Risk Reduction and Management Fund utilization patterns and opportunities for improvement: The cases of Virac and Dolores, Philippines*. https://oxfam.org.ph/download/ldrrmf-utilization-patterns-and-opportunities-for-improvement/
- Oxfam Pilipinas & UP Resilience Institute. (n.d.). *Patterns and changes in the utilization of barangay disaster funds: Evidence from selected communities in Eastern Samar and Catanduanes*. https://oxfam.org.ph/barangay-disaster-funds-study/

### License

Our code is under the [MIT License](LICENSE.md). Datasets remain under the terms of their sources.

### Laws

- Republic Act No. 10121. (2010). *Philippine Disaster Risk Reduction and Management Act of 2010*. https://www.lawphil.net/statutes/repacts/ra2010/ra_10121_2010.html
- Republic Act No. 12076. (2024). *Ligtas Pinoy Centers Act*. https://www.lawphil.net/statutes/repacts/ra2024/ra_12076_2024.html
- Republic Act No. 12287. (2025). *Declaration of State of Imminent Disaster Act*. https://www.lawphil.net/statutes/repacts/ra2025/ra_12287_2025.html

## 9. Video Pitch Presentation Link

youtube.com/watch?v=UNIW654xE_Y
