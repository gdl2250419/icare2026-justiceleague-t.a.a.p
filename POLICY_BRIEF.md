# From response to readiness: using typhoon risk to guide disaster funds

**Policy brief for the ICARE 2026 Policy Hackathon. Project: [Typhoon Priority Explorer](../README.md)**

## Summary

Philippine law now allows governments to act before a typhoon hits, not only after. Public data can show where to act first, but the money does not yet move that way.

- **Bicol and Eastern Visayas have the highest typhoon risk scores.** They stayed in the top two in all 42 versions of our model that we tested.
- **Local governments reported spending about half of their disaster funds.** From 2023 to 2025, they budgeted ₱166.6 billion and reported spending ₱81.6 billion (49%).
- **National disaster fund releases go mostly to recovery.** Outside Quick Response Fund top-ups, we could identify only 2.6% as preparedness.

We recommend that government **use regional risk profiles in pre-disaster assessments, turn unspent local funds into ready-to-use early action plans, and report disaster spending in a way the public can follow.** Most of this can start under existing law.

## 1. The problem

Disaster agencies must decide where to send limited money, goods and people, often within days. The facts they need are public but scattered: storm tracks, poverty, housing, damage and budgets sit in separate files, with different region names and time periods. This makes it hard to answer two basic questions:

1. Which regions face the greatest typhoon risk, and why?
2. Is disaster money being used before storms, or mostly after them?

Three laws make these questions timely:

| Law | What it provides |
|---|---|
| **RA 10121** (2010), Philippine Disaster Risk Reduction and Management Act | Local governments set aside at least 5% of estimated regular revenue for disaster work, 30% of it as a Quick Response Fund. Unspent money goes to a special trust fund for up to five years, then returns to the general fund (Sec. 21) |
| **RA 12076** (2024), Ligtas Pinoy Centers Act | Evacuation centres for every city and municipality. The national council makes a priority list that considers exposure, vulnerability and coping capacity (Sec. 3 and 8) |
| **RA 12287** (2025), Declaration of State of Imminent Disaster Act | Action before a forecast hazard arrives, based on a pre-disaster risk assessment, with a lead time of three to five days (Sec. 5 and 6). Local trust funds may pay for it (Sec. 10) |

## 2. What we analysed

| Question | Data | Period |
|---|---|---|
| Where is risk highest? | PSA poverty statistics, NOAA storm tracks, UP NOAH surge maps, Red Cross 510 housing, rainfall and damage data, DSWD damage reports | Mainly 2006–2025 |
| Are local disaster funds spent? | BLGF Local Disaster Risk Reduction and Management Fund (LDRRMF), from the hackathon repository | 2018–2025 |
| What do national releases pay for? | DBM reports on the National Disaster Risk Reduction and Management Fund (NDRRMF) | 2020–2025 |

**Risk score.** Each region gets a score from 0 to 100, combining hazard (30 points), exposure (25), vulnerability (20) and past housing damage (15), divided by 90. A score of 70 or more is High Priority, and 40 to below 70 is Moderate. Budget figures never affect it. The [README](../README.md#5-methodology) explains the math.

**Spending rate.** This is reported spending divided by budget, in pesos of each year. We left out 201 records with a zero budget and one likely encoding error.

**National releases.** We read the purpose of each of the 203 releases and tagged it by hazard, storm, region and phase (preparedness, response or recovery).

## 3. Findings

### Risk

**Finding 1. Bicol (76.0) and Eastern Visayas (75.1) are the two High Priority regions.** Strong storms, poverty and heavy past damage overlap there. In both, about 1 in 5 families is poor. The order between them can switch, but no version of the model put another region in the top two.

**Finding 2. Regions with similar scores need different support.** CALABARZON (58.4) and Western Visayas (56.3) are close. CALABARZON has the most families near typhoon paths, but its vulnerability is low (12.1). Western Visayas has less exposure (41.2) but heavy past housing damage (87.5). The same package would not suit both.

**Finding 3. A low typhoon score can hide high vulnerability.** BARMM (97.1) and Zamboanga Peninsula (96.9) have the highest vulnerability scores. Few strong storms reach them, but families there may struggle to recover if one does.

### Money

**Finding 4. Local disaster funds do not follow typhoon risk.** In 2025, the rank correlation between funds per family and risk score was 0.05, or almost no relationship. This is expected, because the law ties the fund to each local government's revenue, not its risk. CALABARZON and Central Luzon, the two most exposed regions, were in the lowest third for funds per family every year from 2018 to 2025.

**Finding 5. About half of local disaster funds were reported as spent.**

| LDRRMF, 2023–2025 | Budget | Reported spending | Share spent |
|---|---:|---:|---:|
| 70% part (prevention, preparedness, response, recovery) | ₱117.4 billion | ₱64.9 billion | 55% |
| 30% part (Quick Response Fund) | ₱49.2 billion | ₱16.7 billion | 34% |
| **Total** | **₱166.6 billion** | **₱81.6 billion** | **49%** |

- The Quick Response Fund is stand-by money, so low spending can simply mean a quiet year. **The 70% part is the more useful signal.**
- The typical (median) local government spent 71% of its 70% part. But **396 of 1,723 (23%) spent less than half** over the three years.
- Rates vary by region. Both High Priority regions spent about 60% of the 70% part: Bicol 60% and Eastern Visayas 61%. Central Visayas was lowest at 26%. One large local government explains part of that, but the region is still lowest (45%) when each region's largest local government is left out.

**Finding 6. National releases go mostly to recovery, sometimes years later.** DBM reports show ₱105.1 billion in releases. Of this, ₱61.3 billion topped up agencies' Quick Response Funds. Of the other ₱43.8 billion:

| Phase, from the stated purpose | Amount | Share |
|---|---:|---:|
| Recovery | ₱30.8 billion | 70% |
| Response | ₱7.0 billion | 16% |
| Response and recovery | ₱1.9 billion | 4% |
| **Preparedness** | **₱1.2 billion** | **2.6%** |
| Not stated | ₱3.0 billion | 7% |

Most of the preparedness amount was one 2025 release of ₱712 million for weather radars. Releases naming Typhoon Odette, which struck in December 2021, ran from April 2022 to August 2024.

## 4. Policy recommendations

### 1. Use regional risk profiles in pre-disaster risk assessments

- **Who:** National Disaster Risk Reduction and Management Council (NDRRMC), Office of Civil Defense (OCD) and the regional councils
- **Why:** RA 12287 bases an imminent disaster declaration on a pre-disaster risk assessment that considers local risk profiles. A shared profile saves time when there are only three to five days to act.
- **First step:** pilot the profiles in Bicol and Eastern Visayas before the next peak typhoon season. Test them on past storms before wider use.
- **Findings:** 1, 2 and 3

### 2. Turn unspent local funds into ready-to-use early action plans

- **Who:** local governments, with support from the Department of the Interior and Local Government (DILG) and OCD
- **Why:** RA 12287 allows trust fund money to pay for early action. Plans made in advance help avoid rushed spending.
- **First step:** each local government lists its trust fund balance and prepares a short plan covering what to buy, who receives it, which suppliers are ready and what forecast triggers it. Start with local governments in High Priority regions that spent under half of their 70% part.
- **Findings:** 1 and 5

### 3. Publish a yearly, plain-language report on local disaster funds

- **Who:** Bureau of Local Government Finance (BLGF) and DILG, with the Commission on Audit (COA) as a user of the data
- **Why:** the public can see budgets and spending, but not the reasons for unspent funds or how close trust fund money is to the five-year limit.
- **First step:** add three items to existing reports: trust fund balance by year, main reason for unspent money, and planned use. Local governments that spend under half for three years in a row should get **technical help first, not penalties**.
- **Finding:** 5

### 4. Match support to the factor behind the risk

- **Who:** NDRRMC, Department of Public Works and Highways (DPWH), Department of Human Settlements and Urban Development (DHSUD) and Department of Social Welfare and Development (DSWD)
- **Why:** rank shows where to look, and the factors show what to do.
- **First step:** use the risk factors as one input to the evacuation centre priority list under RA 12076, then plan support by profile:

| Main concern | Example regions | Support to consider first |
|---|---|---|
| High in nearly every factor | Bicol, Eastern Visayas | Evacuation centres, stronger housing and early cash aid together |
| Many families exposed | CALABARZON, Central Luzon, NCR | Evacuation space, transport and relief stocks |
| Heavy past housing damage | Western Visayas, MIMAROPA | Stronger rebuilding and shelter materials |
| High vulnerability, fewer storms | BARMM, Zamboanga Peninsula | Social protection, and plans for a rare strong storm |

- **Findings:** 2, 3 and 4

### 5. Make national disaster releases traceable, and report preparedness separately

- **Who:** Department of Budget and Management (DBM) and NDRRMC
- **Why:** RA 10121 allows the national fund to pay for preparedness (Sec. 22), but readers must work out the purpose of each release from its text.
- **First step:** publish every release as a spreadsheet with standard fields for hazard, storm, region, phase and date. Then review whether to set a yearly preparedness target.
- **Finding:** 6

### 6. Open the data needed for real early warning

- **Who:** PAGASA, OCD, DSWD and the Philippine Statistics Authority (PSA)
- **Why:** we could not include preparedness, score the Negros Island Region or predict risk for an approaching cyclone, because we lacked usable data.
- **First step:** provide a documented, machine-readable forecast feed, and publish evacuation capacity and housing damage by municipality for every major storm.

## 5. How to know it is working

| Measure | Today | Desired direction |
|---|---|---|
| Share of the 70% part spent by local governments | 55% (2023–2025) | Up, with reasons given for unspent funds |
| Local governments that spent under half of the 70% part | 396 of 1,723 | Down |
| Preparedness share of national releases, excluding Quick Response Funds | 2.6% (2020–2025) | Up |
| National releases with no stated phase | ₱3.0 billion | Zero |
| Regions with enough data for a risk score | 17 of 18 | 18 of 18 |

We suggest directions instead of targets. Agencies should set targets once they know why funds go unspent.

## 6. How the Typhoon Priority Explorer supports this

| Recommendation | In the app today | Still to build |
|---|---|---|
| 1. Risk profiles | Regional map, rankings and region pages | Scores for an approaching cyclone |
| 2 and 3. Local funds | Funds per family by region and year | Spending rates and trust fund balances |
| 4. Matched support | Scores for all four factors in each region | City and municipal profiles |
| 5. National releases | Cleaned release table in the repository | A page in the app |

## 7. Limits of this analysis

- **The score compares regions.** It is not a forecast or a probability, and it does not show how much money a region needs.
- **Past damage is the weakest factor.** Many older municipal records have no reported damage, and major storms such as Odette, Egay and Kristine are missing from it.
- **Classes depend on the method.** With a different scaling method, both High Priority regions became Moderate, though they stayed in the top two.
- **Unspent does not mean misused or lost.** Money can move to the trust fund and be spent later. Our data does not show trust fund balances, or why funds were unspent.
- **Local fund data is self-reported, and 2025 figures are preliminary.** In BARMM, spending on the 70% part exactly equals the budget in about half of the records, against about 5% in a typical region. We would check its high spending rate with BLGF before drawing conclusions.
- **Preparedness is also funded elsewhere,** such as through regular agency budgets, which we did not analyse. We assigned the phase of each national release from its text. The 2020, 2022 and 2025 reports end in November.

## 8. References

Full data citations are in the [README](../README.md#8-data-sources).

- Republic Act No. 10121. (2010). *Philippine Disaster Risk Reduction and Management Act of 2010*. https://www.lawphil.net/statutes/repacts/ra2010/ra_10121_2010.html
- Republic Act No. 12076. (2024). *Ligtas Pinoy Centers Act*. https://www.lawphil.net/statutes/repacts/ra2024/ra_12076_2024.html
- Republic Act No. 12287. (2025). *Declaration of State of Imminent Disaster Act*. https://www.lawphil.net/statutes/repacts/ra2025/ra_12287_2025.html
- ICARE 2026 Policy Hackathon – UP-NCPAG GRIT Labs. (2026). *LGU Local Disaster Risk Reduction and Management Fund (LDRRMF) panel dataset, 2018–2025* [Data set]. Derived from the Bureau of Local Government Finance LIFT System. https://blgf.gov.ph/lgu-fiscal-data/
- Department of Budget and Management. (2020–2025). *Status of National Disaster Risk Reduction and Management Fund* [Reports]. https://www.dbm.gov.ph

To reproduce the budget figures, run `python -m risk.policy_figures`. Risk scores and funds per family are in `outputs/typhoon_risk/v3.0.0/`.
