# TAAAP: Typhoon Alert and Adaptive Action Platform

*Tap to Check. Tap to Protect.*

**An early-warning tool for planning. It shows which Philippine regions are most at risk from typhoons, and why, before the next one arrives.**

## 1. Project Title and Overview

Typhoon response often starts after the damage is done, and national disaster funds go mostly to recovery. Outside Quick Response Fund top-ups, we could identify only 2.6% of releases from 2020 to 2025 as preparedness. The information that could guide earlier action, such as storm history, poverty, housing quality and past damage, is public, but it sits in separate files from separate agencies.

**TAAAP** brings that information together and gives each region a **risk score from 0 to 100**. The score works as an early warning for planning: it points to the regions that need attention first. The parts behind the score help explain what each region may need.

| If a region scores high in | It means | Needs to look at first |
|---|---|---|
| **Hazard** | Storms are frequent or strong, with heavy rain or surge-prone land | Warning systems, evacuation routes, coastal and flood protection |
| **Exposure** | Many families live near typhoon paths | Evacuation space, relief supplies, transport |
| **Vulnerability** | Many families are poor or live in weak housing | Safer housing, cash and livelihood support |
| **Past damage** | Storms have destroyed a large share of homes | Rebuilding to stronger standards, shelter assistance |

TAAAP is built around three decisions, which its first screen asks you to pick from:

| Decision | When | Where in the app |
|---|---|---|
| **Where should we prepare first, and for what?** | Between storms | *Action plan*: each region's tier, what drives its risk, the actions those point to with lead agencies and legal basis, planning figures in families, funding status and how stable its ranking is |
| **A storm is coming: who must act, on what, and by when?** | Before landfall | *Action plan* ranked for that storm (`#/plan/storm/<storm>`): regions ordered by the storm's impact on them, with what to do by when. Also the *Act* tab of a simulated or custom storm: for each region in reach, the hours to impact and the 72/48/24/12 h action windows, marked open now, next, later or closed |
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
| **Action plan** (`#/plan`) | Regions in four lanes: *Act first* (High Priority), *Plan this season* (Moderate), *Maintain* (Lower) and *Fill the data gap* (NIR). One toolbar holds every control: what to rank by, whose tasks to show, and download or print. *Act first* regions open as full cards; the other lanes show one line per region (its first task) that opens on demand. Each card shows what drives the region's risk (factors scoring 60 or more), the recommended actions with lead agencies and legal basis, planning figures (families, poor families, households in weak housing), local funds per family and a confidence level from the 42-version sensitivity test. Lower Priority regions with very high vulnerability (BARMM, Zamboanga Peninsula) are flagged for watch. Filter by agency (`#/plan/DSWD`), compare up to three regions, export the task list as CSV or print it. **Rank regions for** a storm (Typhoon Amihan, Typhoon Bagwis or your plotted custom storm) and the order follows that storm instead: each region's *storm impact* combines the storm's wind and rain there (weighted by how close the centre passes) with the people at risk, so a region the storm hits hard moves to the top whatever its rank between storms (with Bagwis, CAR moves from 11th to 3rd). The storm view has two parts: *Who is hit hardest*, a ranked table with each region's impact (Severe, High, Moderate or Low), when it is reached, its between-storm rank (▲ marks regions the storm lifts) and what drives it; and *What to do, by when*, one timeline grouped by deadline (do now, within 12 h, within 24 h, later), listing each action once with its lead agencies and the regions it applies to. |
| **3D priority map** (`#/`) | The 18 regions in their priority-class colours on a 3D map of the Philippines. A small key in the corner shows how many regions are in each class. Hover a region for its score, or click it for a card with its rank, class, what to do there (tier, confidence and first two actions), the four factors and its local disaster funds, plus how close the storm came if one is playing. You can zoom in and out, reset the view and turn the terrain contours on or off. |
| **Cyclone replay** (`#/storm/<id>`) | Search for any of the 945 storms and replay its track, with the 34-, 50- and 64-knot wind rings. The regions within 100 km light up as the storm moves. The controls shrink to a small bar at the bottom so the map stays clear. Pick play or pause, a speed of 1×, 2× or 4×, or drag the timeline. |
| **Priorities** (`#/priorities`) | The ranking table, with each region's factor scores and the backend's checks. You can download it as a CSV file. |
| **Region profiles** (`#/area/<code>`) | A gauge of the region's risk score with the class bands, and its place among all regions. A stacked bar shows how much each factor adds to the score, and the eight indicators are compared with the median region. There is also a chart of local disaster funds per family by year, and the storms that crossed the region, by year and strength, with the six strongest listed. |
| **Disaster funds** (`#/funding`) | Local disaster funds per family next to priority, for each fiscal year from 2018 to 2025, with the backend's flags. |
| **Executive summary** (`#/summary`) | A one-page summary to print or save as a PDF. It has the ranking with score bars and class labels, and a small map of the regions. |
| **Method & limits** (`#/method`) | The method shown as diagrams: the four steps, the factor and indicator weights, the class bands, and how much each region's rank changes across the 42 tested versions of the model. There is also a chart of how strongly the indicators are related, the result of the recalculation check, and what was left out and why. |

Every number on screen comes from the backend. If the backend doesn't respond, the page says so and leaves the space empty, rather than showing made-up figures. The interface uses frosted-glass cards and applies common UI/UX principles (such as Hick's, Fitts's and Jakob's laws), noted in the code comments.

The app does not yet show spending rates, trust fund balances, national releases, city and municipal scores, or live forecasts. The spending and national release figures in this README come from our separate analysis (`python -m risk.policy_figures`).

> **What the score is not.** It is not a weather forecast or a probability. It compares regions using past and current data, to support planning between storms. During a storm, follow PAGASA and your local disaster office.

**Where we want to take it.** We hope to make the app predictive, so it can show risk scores for an upcoming tropical cyclone before it arrives. We can't do that yet because we don't have a live PAGASA forecast feed. See [Our goal: risk scores for upcoming cyclones](#our-goal-risk-scores-for-upcoming-cyclones).

## 2. Team Members

**Team:** Justice League | **Track:** Student

<!-- TODO: add team members and faculty adviser -->
- [Name] — [Role / Degree Program or Affiliation]

## 3. Policy Overview

**Context.** Typhoons don't affect every region equally. Some face more and stronger storms, while others have more poor families or weaker housing. The data that shows this is scattered across agencies, and local disaster budgets are tied to each local government's revenue, not its risk. We ask two questions:

1. Which regions face the greatest typhoon risk, and why?
2. Is disaster money used for preparedness and early action, or mostly for response and recovery?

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

### How we checked it

- **Recalculation:** a separate script recalculates every score from the published indicator values, and the results match.
- **Sensitivity:** we tested 42 other versions of the model, changing weights, scaling and definitions, and removing indicators and whole factors. Bicol and Eastern Visayas were the top two in all 42. Classes are less stable: 14 of the 17 scored regions changed class in at least one version.
- **Source checks:** we compared the Red Cross 510 data with other sources where we could, and rejected the columns that failed. We had no second source for its rainfall data.

These checks test the calculation and how stable the ranking is. They do not show that the score predicts future damage.

### How we analyzed disaster funds

This analysis is separate from the score.

- **Local funds (LDRRMF):** reported spending divided by budget, 2023–2025. We left out records with a zero budget and one likely encoding error.
- **National releases (NDRRMF):** we read the stated purpose of 203 releases from 2020 to 2025 and tagged each one as preparedness, response or recovery. The tags are our own reading, not DBM's, and are listed in [`ndrrmf_release_tags.csv`](data/reference/ndrrmf_release_tags.csv).

Full details of the model are in [docs/TYPHOON_RISK_MODEL.md](docs/TYPHOON_RISK_MODEL.md).

## 6. Insights and Analyses

This section has our main findings and policy recommendations. The full analysis is in our [policy brief](POLICY_BRIEF.md).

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

**How to read these results.** The scores show each region's overall typhoon risk, not the risk from one storm. They are not an average of every cyclone in history. They combine:

- **Storm history, 2006–2025:** how often storms came near, how strong the strongest one was, and how many families were near a typhoon's path in an average year. This covers the 206 recorded tropical cyclones that passed within 100 km of a region.
- **Rainfall and housing damage** from selected storms, not all of them (rainfall 2006–2020, damage 2006–2024).
- **Conditions on the ground:** storm surge zones, poverty and housing quality.

Together, these support the view that higher-scoring regions, led by Bicol and Eastern Visayas, are more prone to typhoon risk than the others. They do not predict where the next cyclone will go.

**The results can grow with new data.** Future cyclones can be added as their tracks and damage reports are published, and the scores recalculated. If a live forecast feed becomes available, we also hope to analyze cyclones before they arrive. See [Our goal: risk scores for upcoming cyclones](#our-goal-risk-scores-for-upcoming-cyclones).

### What we found

1. **Bicol (76.0) and Eastern Visayas (75.1) have the highest risk scores.** They were the top two in all 42 versions we tested. Strong storms, poverty and heavy past damage overlap there: about 1 in 5 families is poor in both regions.
2. **Regions with similar scores can need different things.** CALABARZON (58.4) and Western Visayas (56.3) are close. CALABARZON has the most families near typhoon paths, while Western Visayas stands out for past housing damage.
3. **A lower typhoon score can hide high vulnerability.** BARMM (97.1) and Zamboanga Peninsula (96.9) have the highest vulnerability scores. Fewer and weaker storms reach them, but families there may struggle to recover if a strong one does.
4. **Local disaster funds do not follow typhoon risk.** In 2025, the rank correlation between funds per family and risk score was 0.05, or almost no relationship. CALABARZON and Central Luzon, the two most exposed regions, were in the lowest third for funds per family every year from 2018 to 2025. In 2025, they had about ₱1,800 per family, against ₱3,371 in CAR. This does not show whether the funds are enough.
5. **Local governments reported spending 49% of their disaster fund budgets** from 2023 to 2025. Of 1,723 local governments, 396 (23%) spent less than half of the 70% part over the three years.

   | LDRRMF, 2023–2025 | Budget | Reported spending | Share spent |
   |---|---:|---:|---:|
   | 70% part (prevention, preparedness, response, recovery) | ₱117.4 billion | ₱64.9 billion | 55% |
   | 30% part (Quick Response Fund) | ₱49.2 billion | ₱16.7 billion | 34% |
   | **Total** | **₱166.6 billion** | **₱81.6 billion** | **49%** |

   *Source: BLGF LDRRMF data. 2025 is preliminary.*

6. **National releases go mostly to recovery.** From 2020 to 2025, DBM reports show ₱105.1 billion in releases, of which ₱61.3 billion topped up agencies' Quick Response Funds. The other ₱43.8 billion was for:

   | Stated purpose | Amount | Share |
   |---|---:|---:|
   | Recovery | ₱30.8 billion | 70% |
   | Response | ₱7.0 billion | 16% |
   | Response and recovery | ₱1.9 billion | 4% |
   | **Preparedness** | **₱1.2 billion** | **2.6%** |
   | Not stated | ₱3.0 billion | 7% |

   *Source: DBM NDRRMF status reports, tagged by us. The 2020, 2022 and 2025 reports end in November. Shares may not add up to 100% because of rounding.*

### Policy recommendations

| # | Recommendation | Lead agencies | Based on |
|---:|---|---|---|
| | **Pillar 1. Strategic risk mapping and data integration** | | |
| 1 | **Use regional risk profiles in pre-disaster risk assessments** under RA 12287. Pilot in Bicol and Eastern Visayas, and test on past typhoons before expanding | NDRRMC, OCD, regional councils | Findings 1–3 |
| 2 | **Expand access to risk and early warning data:** machine-readable forecasts, and municipal data on evacuation capacity, housing damage and vulnerability | PAGASA, OCD, DSWD, PSA | Data gaps |
| | **Pillar 2. Risk-informed resources and preparedness** | | |
| 3 | **Turn unspent local funds into ready-to-use early action plans**, covering what to buy, who receives it, costs, suppliers and the forecast that triggers it. Help high-risk local governments with low spending first | Local governments, DILG, OCD | Findings 1, 5 |
| 4 | **Match support to the factor behind the risk**, such as housing support in Bicol and Eastern Visayas, evacuation space and relief logistics in highly exposed regions, and social protection in BARMM | NDRRMC, DPWH, DHSUD, DSWD | Findings 2–4 |
| | **Pillar 3. Transparency, accountability and governance** | | |
| 5 | **Publish local disaster fund balances, spending, reasons for unspent money and planned use** in one standard format. Offer technical help before penalties | BLGF, DILG, COA | Finding 5 |
| 6 | **Make national releases traceable** by hazard, place, date, purpose and phase, and report preparedness separately | DBM, NDRRMC | Finding 6 |

The [policy brief](POLICY_BRIEF.md#4-policy-recommendations) explains the reason and first step for each one. Its numbering is different.

**Proposed roadmap**

| Phase | Activities | Agencies |
|---|---|---|
| **Short term** (0–6 months) | Pilot risk profiles in Bicol and Eastern Visayas; identify local governments with low spending; prepare early action plan templates | NDRRMC, OCD, DILG, local governments |
| **Medium term** (6–12 months) | Use risk profiles in pre-disaster assessments; improve trust fund reporting; set standard categories for national releases | NDRRMC, BLGF, DBM, COA |
| **Long term** (12–24 months) | Expand risk profiles to all regions; add municipal data; strengthen forecast-based early action | NDRRMC, PAGASA, OCD, PSA, local governments |

**How to know it is working**

| Measure | Today | Desired direction |
|---|---|---|
| Share of the 70% part spent by local governments | 55% (2023–2025) | Up, with reasons given for unspent funds |
| Local governments that spent less than half of the 70% part | 396 of 1,723 | Down |
| Preparedness share of national releases, excluding Quick Response Fund top-ups | 2.6% (2020–2025) | Up |
| Regions with enough data for a risk score | 17 of 18 | 18 of 18 |

**Sustainable Development Goals supported:** SDG 11 (Sustainable Cities and Communities), SDG 13 (Climate Action), SDG 16 (Peace, Justice and Strong Institutions) and SDG 17 (Partnerships for the Goals).

### Limits to keep in mind

- **Past damage is the weakest factor.** Many municipality records in the 2006–2020 data have no damage reported, and these add nothing to the total, so damage may be understated. Reporting is especially thin in Zamboanga Peninsula, SOCCSKSARGEN and NCR.
- **Some major storms are missing from past damage:** Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms. They still count in storm frequency, strength and exposure.
- **Preparedness is not measured.** The score does not show how ready a region is.
- **Classes can change with the method.** With a different scaling method, both High Priority regions became Moderate, though they stayed in the top two.
- **Unspent funds are not necessarily misused or lost.** They can move to a trust fund and be used later, and our data does not show those balances. Local figures are self-reported, and 2025 is preliminary.
- **Preparedness is also funded elsewhere,** such as through regular agency budgets, which we did not analyze.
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

**Hypothetical storms.** In the cyclone simulation, the storm picker has an *Upcoming storms* group with two fictional storms, both labelled HYPOTHETICAL SIMULATION: Typhoon Amihan (SIM-AMIHAN), which intensifies rapidly before landfall in Eastern Visayas and crosses Bicol, and Typhoon Bagwis (SIM-BAGWIS), which peaks a day out and weakens slightly before crossing Northern and Central Luzon. (Amihan is also the Filipino name of the northeast monsoon; here it only names a made-up storm.) They show what the app could do with a live PAGASA forecast feed, which it does not have: a forecast track and cone, intensity, wind, pressure, simulated rainfall, the regions in reach with their backend priority class and score, and a 0–100 risk score built from the 501 past storms that came within 100 km of a region. Each storm has a preset forward speed and peak intensity (Amihan: 20 km/h, super typhoon; Bagwis: 20 km/h, typhoon), shown as fixed labels like its track. The app loads that scenario (`/api/simulation/<storm>-<speed>-<intensity>`); the backend still writes all 18 speed × intensity combinations, which the tests use to check the model. A third entry, *Custom storm*, lets you plot a track on the map (or type coordinates) and set its peak wind, forward speed, size and rain; it is built in the browser with the same rules, and its *Past storms* tab matches it against the same 501 past storms with the backend's similarity rule (`/api/simulation/analogs`, historical data); it has no risk score. There are two ways to plot the track. With *Click points*, a ghost dot follows the pointer and each click adds a point exactly under it. With *Draw course*, you hold and drag along the path the storm will take; the drawn line is simplified to at most 8 points that keep its turns, and it replaces the current track. Any plotted point can be dragged to a new place, and the track passes through every point. Rainfall is never observed data: it comes from the R-CLIPER rain-rate profile (Tuleya et al. 2007) and is only drawn for simulated storms, in four levels (light < 2.5, moderate 2.5–7.5, heavy 7.5–15, extreme ≥ 15 mm/h). The map's layer switches (trajectory, projected path, intensity, wind rings, wind speed, wind direction, rainfall, affected regions) also work on past storms, except rainfall; wind speed and direction are modelled from each storm file's wind, size, heading and speed. The timeline marks T0, T+6, T+12, T+24, T+48 and T+72 h. Each storm panel opens on an *Act* tab: for every region within 100 km it counts back 72, 48, 24 and 12 h from when the centre first comes within 100 km, lists the actions due in each window with their lead agencies (pre-positioning relief, opening evacuation centres, anticipatory cash for poor families, pre-emptive evacuation of light-material homes, surge zones and flood areas, class and sea-travel suspensions), and marks each window open now, next, later or closed at the playback time. Actions depend on the region (poverty, weak housing and surge flags from the model) and on the storm (direct hit, heavy rain). When an advisory comes too late for the earliest windows, the panel says so. The tab opens with one decision card: the next region reached, what to do now, a short-warning note when deadlines have already passed, the regions hit hardest, and a link to the action plan ranked for that storm. **Storm impact** per region (0–100) = hazard<sup>0.6</sup> × people at risk<sup>0.4</sup>: hazard is 60% wind (centre wind within 100 km, 62–280 km/h, times the proximity weight: 1 for a direct hit, 0 at 100 km) and 40% simulated storm-total rain (50–400 mm); people at risk is population exposure (factor B) and socioeconomic vulnerability (factor C), weighted 25:20 as in the model. Levels: Severe 50+, High 30–50, Moderate 15–30, Low below 15. The backend writes it for Amihan and Bagwis (`storm_impact` in each region row); a custom storm uses the same rule in the browser, and a test checks the two use the same constants. Historical storms (`data/ui/storms`), simulated storms (`data/ui/simulation`) and any future real forecast are kept apart; the simulation reads the backend's priority results and never changes them. The weights are in `risk/simulation.py`.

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

**Storm strength**

- ESCAP/WMO Typhoon Committee. (2011). *Report on amendments to the Typhoon Committee Operational Manual* (WRD/TC.43/5.1 Add. 1). https://www.typhooncommittee.org/43rd/docs/item5/item%205.1_Add.1_TOM_Amendments.pdf
- Philippine Atmospheric, Geophysical and Astronomical Services Administration. (n.d.). *About tropical cyclones*. https://www.pagasa.dost.gov.ph/information/about-tropical-cyclone (storm categories)

### License

Our code is under the [MIT License](LICENSE.md). Datasets remain under the terms of their sources.

### Laws

- Republic Act No. 10121. (2010). *Philippine Disaster Risk Reduction and Management Act of 2010*. https://www.lawphil.net/statutes/repacts/ra2010/ra_10121_2010.html
- Republic Act No. 12076. (2024). *Ligtas Pinoy Centers Act*. https://www.lawphil.net/statutes/repacts/ra2024/ra_12076_2024.html
- Republic Act No. 12287. (2025). *Declaration of State of Imminent Disaster Act*. https://www.lawphil.net/statutes/repacts/ra2025/ra_12287_2025.html

## 9. Video Pitch Presentation Link

youtube.com/watch?v=UNIW654xE_Y
