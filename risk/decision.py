"""Decision guidance: turns the model's results into what to do, where, who leads and by when.

    python -m risk.decision          # after risk.run (model outputs)

Written files (served read-only by api/server.py):

    data/ui/decision/guide.json      the decisions the app supports, the lead agencies, the action
                                     catalogue, and one row per region: its tier, what drives its risk,
                                     the actions those drivers point to, planning figures in families,
                                     its funding status and how stable its place is across the 42
                                     tested versions of the model; plus the storm action windows
                                     (72/48/24/12 h before impact) the app applies to a simulated or
                                     custom storm
    api/schemas/decision.schema.json its JSON Schema (the frontend's contract is generated from it)

Nothing here changes or recomputes a score. Every rule is a stated threshold on a published output:

- A factor or indicator "drives" a region's risk when its 0-100 score is DRIVER (60) or more, that is,
  the region is in about the top 40% of regions on it. Each driver points to the actions the README's
  factor table and policy recommendations 3-4 name for it, with the lead agencies and legal basis.
- Tier comes from the priority class (High: act first; Moderate: plan this season; Lower: maintain),
  with one exception from finding 3: a Lower Priority region whose vulnerability is WATCH (90) or more
  is flagged, because a strong storm there would hit families who struggle to recover.
- Confidence comes from the sensitivity test (risk/analysis.py): how often the region's class changed
  and how far its rank moved across the 42 variants.
- Planning figures multiply the region's families (PSA 2023, as in the funding analysis) by its poverty
  and weak-housing shares, and use B1's families near a typhoon centre in an average year. They size
  preparation; they are not forecasts of people affected by any storm.

The guidance is advisory. Decisions stay with the NDRRMC, OCD, the regional councils and LGUs, and
PAGASA remains the source of forecasts and warnings.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "ui" / "decision"
SCHEMA_OUT = ROOT / "api" / "schemas" / "decision.schema.json"
SCHEMA_VERSION = "1.0.0"

DRIVER = 60        # factor or indicator score at which it drives the region's risk
STRONG = 80        # ... strongly
WATCH = 90         # vulnerability at which a Lower Priority region is flagged

DISCLAIMER = ("Advisory guidance built from the TAAAP risk model by stated rules. It supports, and does not replace, decisions by "
              "the NDRRMC, OCD, regional councils and local governments. PAGASA is the official source of forecasts and warnings.")

AGENCIES = [
    ("OCD", "Office of Civil Defense", "Coordinates preparedness and response; secretariat of the NDRRMC and regional councils"),
    ("DSWD", "Department of Social Welfare and Development", "Relief goods, evacuation centre management, cash aid"),
    ("LGU", "Local governments (provinces, cities, municipalities)", "Local disaster offices: warnings, evacuation, LDRRMF"),
    ("DPWH", "Department of Public Works and Highways", "Roads, drainage, flood and coastal protection, heavy equipment"),
    ("DHSUD", "Department of Human Settlements and Urban Development", "Housing, shelter assistance, building back better"),
    ("DOH", "Department of Health", "Hospitals, medicines, health emergency teams"),
    ("DILG", "Department of the Interior and Local Government", "LGU preparedness, Operation L!sto, early action plans"),
    ("DBM", "Department of Budget and Management", "NDRRMF releases, Quick Response Funds"),
    ("BLGF", "Bureau of Local Government Finance", "LDRRMF reporting and trust fund balances"),
    ("PAGASA", "Philippine Atmospheric, Geophysical and Astronomical Services Administration", "Forecasts and warnings"),
    ("PCG", "Philippine Coast Guard", "Sea travel suspensions, maritime rescue"),
    ("DepEd", "Department of Education", "Class suspensions, schools used as evacuation centres"),
    ("PSA", "Philippine Statistics Authority", "Population, poverty and housing data"),
]

DECISIONS = [
    {"id": "prepare", "question": "Which regions will this storm hit hardest, and what do they need?",
     "use": "Before a storm: rank regions by the simulated storm's risk to them, see what drives it and which actions and agencies it points to.",
     "users": ["NDRRMC", "OCD", "Regional DRRM councils", "DSWD", "DPWH", "DHSUD"], "page": "plan"},
    {"id": "respond", "question": "A storm is coming: who must act, on what, and by when?",
     "use": "Before landfall: for each region in reach, the hours to impact and the action windows still open.",
     "users": ["OCD", "Regional DRRM councils", "LGU disaster offices", "DSWD"], "page": "storm"},
    {"id": "fund", "question": "Where does money lag behind risk?",
     "use": "Budget season: local disaster funds per family beside priority, with the response each gap points to.",
     "users": ["DBM", "DILG", "BLGF", "COA", "LGUs"], "page": "funding"},
]

# Between-storm actions. `driver`: the factor (A-D) or indicator (A3, A4, C1, C2) whose score must reach
# DRIVER; `funding` and `data` are set by the region's funding flag and data status. {families},
# {exposed}, {poor}, {weak}, {weak_pct}, {poor_pct}, {surge_pct} are filled per region.
ACTIONS = [
    {"id": "warn", "driver": "A", "title": "Check that warnings reach every barangay before the season",
     "detail": "Test the warning chain from PAGASA bulletins to barangay alarms, and update evacuation routes.",
     "agencies": ["OCD", "LGU", "PAGASA"], "basis": "RA 10121"},
    {"id": "surge", "driver": "A4", "title": "Agree surge evacuation triggers for coastal barangays",
     "detail": "{surge_pct}% of mapped land is in a medium or high storm surge zone in the worst case. List the coastal barangays and agree when they evacuate.",
     "agencies": ["LGU", "OCD", "DPWH"], "basis": "RA 12287 Sec. 5-6 (pre-disaster risk assessment)"},
    {"id": "flood", "driver": "A3", "title": "Prepare flood and landslide evacuation plans",
     "detail": "Past storms brought very heavy 24-hour rain here. Clear drainage and mark flood- and landslide-prone areas before the season.",
     "agencies": ["LGU", "DPWH"], "basis": "RA 10121"},
    {"id": "space", "driver": "B", "title": "Secure evacuation space and relief stock for {exposed} families",
     "detail": "About {exposed} families live within 50 km of a typhoon's centre in an average year. Plan evacuation centre space and pre-positioned food packs for them.",
     "agencies": ["DSWD", "LGU", "OCD"], "basis": "RA 12076 (Ligtas Pinoy Centers)"},
    {"id": "cash", "driver": "C1", "title": "Pre-arrange anticipatory cash aid for {poor} poor families",
     "detail": "{poor_pct}% of families are poor. Agree the list, the amount and the forecast trigger so cash reaches them before landfall.",
     "agencies": ["DSWD", "LGU"], "basis": "RA 12287 Sec. 10 (early action funds)"},
    {"id": "housing", "driver": "C2", "title": "Strengthen light-material homes and plan their early evacuation",
     "detail": "{weak_pct}% of homes, about {weak} households, have a light or salvaged roof or wall. Retrofit where possible and evacuate them first.",
     "agencies": ["DHSUD", "LGU", "DSWD"], "basis": "RA 10121"},
    {"id": "rebuild", "driver": "D", "title": "Rebuild to stronger standards and stock shelter repair kits",
     "detail": "Storms have destroyed a large share of homes here. Use stronger standards when rebuilding and keep shelter kits ready.",
     "agencies": ["DHSUD", "DSWD", "DPWH"], "basis": "RA 10121"},
    {"id": "fund", "driver": "funding", "title": "Draft an early action plan funded from the LDRRMF",
     "detail": "Local disaster funds per family are in the lowest third of regions (FY {fy}: PHP {per_family} per family). Plan what to buy, for whom and on which trigger, from the 70% part and the special trust fund.",
     "agencies": ["LGU", "DILG", "BLGF"], "basis": "RA 10121 Sec. 21; RA 12287 Sec. 10"},
    {"id": "data", "driver": "data", "title": "Complete the region's housing and damage data",
     "detail": "The region has no complete score, so its priority is unknown. Collect weak-housing and past-damage data for all its provinces.",
     "agencies": ["PSA", "OCD"], "basis": "Recommendation 2"},
    {"id": "maintain", "driver": "none", "title": "Keep standard preparedness and review it yearly",
     "detail": "No factor stands out here. Keep warnings, evacuation plans and relief stock current.",
     "agencies": ["LGU", "OCD"], "basis": "RA 10121"},
]

TIERS = {
    "High Priority": ("act-first", "Act first", "Pilot pre-disaster risk assessments and early action plans here first."),
    "Moderate Priority": ("plan", "Plan this season", "Prepare for the drivers below during the coming season."),
    "Lower Priority": ("maintain", "Maintain", "Keep standard preparedness; few storms reach this region."),
    "Unclassified": ("data-gap", "Fill the data gap", "The score is incomplete, so priority is unknown."),
}

# Regions are triaged by the simulated storm's risk to them (the map's Region risk: the storm's wind,
# hours at storm force and what similar past storms did there, scaled by the region's exposure and
# vulnerability; frontend/src/sim/regionRisk.ts). `levels`: the risk levels in the tier; `min_score`:
# below it a Low region is outside the storm's reach.
STORM_TIERS = [
    {"id": "act-now", "label": "Act now", "levels": ["Very high", "High"], "min_score": 40,
     "text": "This storm puts these regions at high risk: first call on relief stock, teams and funds."},
    {"id": "prepare", "label": "Prepare", "levels": ["Moderate"], "min_score": 20,
     "text": "Real but lesser risk: open the early windows and be ready to scale up if the track shifts."},
    {"id": "monitor", "label": "Monitor", "levels": ["Low"], "min_score": 1,
     "text": "Some risk from this storm: keep on alert."},
    {"id": "outside", "label": "Outside this storm's reach", "levels": ["Low"], "min_score": 0,
     "text": "This storm barely reaches these regions: keep normal readiness and support the hit regions."},
]

# Storm action windows, applied by the app to each region within reach of a simulated or custom storm.
# `when`: conditions that must all hold for the region (see CONDITIONS).
STAGES = [
    {"id": "h72", "hours_before": 72, "label": "72 h before impact", "actions": [
        {"id": "alert", "title": "Convene the regional DRRM council and raise the alert level", "agencies": ["OCD"], "when": []},
        {"id": "preposition", "title": "Pre-position food packs and relief items", "agencies": ["DSWD", "OCD"], "when": ["within_100km"]},
        {"id": "release", "title": "Ready the Quick Response Fund and early action funds", "agencies": ["LGU", "DBM"], "when": ["within_100km"]},
    ]},
    {"id": "h48", "hours_before": 48, "label": "48 h before impact", "actions": [
        {"id": "centres", "title": "Open and stock evacuation centres", "agencies": ["LGU", "DSWD"], "when": ["within_100km"]},
        {"id": "cash", "title": "Release anticipatory cash to poor families", "agencies": ["DSWD", "LGU"], "when": ["within_100km", "poverty"]},
        {"id": "teams", "title": "Position rescue teams, boats and heavy equipment", "agencies": ["OCD", "DPWH"], "when": ["severe"]},
        {"id": "health", "title": "Stock hospitals and check backup power", "agencies": ["DOH"], "when": ["within_100km"]},
    ]},
    {"id": "h24", "hours_before": 24, "label": "24 h before impact", "actions": [
        {"id": "evac-homes", "title": "Pre-emptively evacuate light-material homes", "agencies": ["LGU"], "when": ["within_100km", "weak_housing"]},
        {"id": "evac-surge", "title": "Evacuate coastal barangays in surge zones", "agencies": ["LGU"], "when": ["direct_hit", "surge"]},
        {"id": "evac-flood", "title": "Evacuate flood- and landslide-prone areas", "agencies": ["LGU"], "when": ["heavy_rain"]},
        {"id": "suspend", "title": "Suspend classes and sea travel", "agencies": ["LGU", "DepEd", "PCG"], "when": ["within_100km"]},
    ]},
    {"id": "h12", "hours_before": 12, "label": "12 h before impact", "actions": [
        {"id": "complete", "title": "Complete evacuations; everyone else shelters in place", "agencies": ["LGU"], "when": ["within_100km"]},
        {"id": "crews", "title": "Put power, water and road crews on standby", "agencies": ["DPWH", "LGU"], "when": ["within_100km"]},
    ]},
]
CONDITIONS = {
    "within_100km": "The storm centre passes within 100 km of the region",
    "direct_hit": "The storm centre crosses the region",
    "severe": "Direct hit, or heavy or extreme simulated rain",
    "heavy_rain": "Heavy or extreme simulated rain (7.5 mm/h or more)",
    "poverty": f"Poverty (C1) scores {DRIVER} or more",
    "weak_housing": f"Weak housing (C2) scores {DRIVER} or more",
    "surge": f"Storm surge zone (A4) scores {DRIVER} or more",
}


def load(name: str) -> list | dict:
    cfg = json.loads((ROOT / "risk" / "config.json").read_text(encoding="utf-8"))
    folder = ROOT / "outputs" / "typhoon_risk" / f"v{cfg['model_version']}"
    return json.loads((folder / f"{name}.json").read_text(encoding="utf-8"))


def num(v: float | None) -> str:
    """Rounded for planning: 186,490 → '186,000'."""
    if v is None:
        return "an unknown number of"
    step = 1000 if v >= 10_000 else 100 if v >= 1000 else 10
    return f"{int(round(v / step) * step):,}"


def confidence(p: dict, sens: dict | None) -> dict:
    if p["priority_classification"] == "Unclassified" or not sens:
        return {"level": "Not rated", "largest_rank_shift": None, "class_change_pct": None, "variants": None,
                "text": "Not scored, so there is no rank to test."}
    shift, pct, n = sens["largest_rank_shift"], sens["share_of_variants_with_class_change_pct"], sens["variants_tested"]
    same = n - sens["variants_with_class_change"]
    level = "High" if pct <= 5 and shift <= 3 else "Medium" if pct <= 10 and shift <= 5 else "Low"
    return {"level": level, "largest_rank_shift": shift, "class_change_pct": round(pct, 1), "variants": n,
            "text": f"Same class in {same} of {n} tested versions of the model; rank moves at most {shift} place{'s' if shift != 1 else ''}."}


def build() -> dict:
    head = load("regional_priority")
    pri = head["data"]
    factors: dict[str, dict] = {}
    for f in load("factor_results")["data"]:
        factors.setdefault(f["region_psgc"], {})[f["factor_id"]] = f
    inds: dict[str, dict] = {}
    for i in load("indicator_results")["data"]:
        inds.setdefault(i["region_psgc"], {})[i["indicator_id"]] = i
    fund = load("funding_comparison")["data"]
    fy = max(r["fiscal_year"] for r in fund)
    fund_now = {r["region_psgc"]: r for r in fund if r["fiscal_year"] == fy}
    ranked = sorted((r for r in fund_now.values() if r["funding_per_family_php"] is not None), key=lambda r: r["funding_per_family_php"])
    fund_rank = {r["region_psgc"]: k + 1 for k, r in enumerate(ranked)}
    sens = {s["region_psgc"]: s for s in load("validation_report")["data"]["sensitivity"]["by_region"]}
    cfg = json.loads((ROOT / "risk" / "config.json").read_text(encoding="utf-8"))

    def score(code: str, key: str) -> float | None:
        if key in "ABCD":
            return factors.get(code, {}).get(key, {}).get("factor_score")
        return inds.get(code, {}).get(key, {}).get("normalized_score")

    def raw(code: str, key: str) -> float | None:
        return inds.get(code, {}).get(key, {}).get("raw_value")

    regions = []
    for p in sorted(pri, key=lambda r: (r["priority_rank"] is None, r["priority_rank"] or 0)):
        code, cls = p["region_psgc"], p["priority_classification"]
        fr = fund_now.get(code, {})
        families = fr.get("families")
        poor_pct, weak_pct, surge_pct = raw(code, "C1"), raw(code, "C2"), raw(code, "A4")
        fill = {"families": num(families), "exposed": num(raw(code, "B1")),
                "poor": num(families * poor_pct / 100 if families and poor_pct is not None else None),
                "weak": num(families * weak_pct / 100 if families and weak_pct is not None else None),
                "poor_pct": "?" if poor_pct is None else f"{poor_pct:.0f}", "weak_pct": "?" if weak_pct is None else f"{weak_pct:.0f}",
                "surge_pct": "?" if surge_pct is None else f"{surge_pct:.0f}", "fy": fy,
                "per_family": "?" if fr.get("funding_per_family_php") is None else f"{fr['funding_per_family_php']:,.0f}"}

        drivers = []
        for fid in "ABCD":
            s = score(code, fid)
            if s is not None and s >= DRIVER:
                f = factors[code][fid]
                drivers.append({"factor_id": fid, "name": f["factor_name"], "score": round(s, 1), "strong": s >= STRONG})
        drivers.sort(key=lambda d: -d["score"])

        low_funded = bool(fr.get("relatively_low_funded")) and cls in ("High Priority", "Moderate Priority")
        actions = []
        for a in ACTIONS:
            d = a["driver"]
            if d == "funding":
                hit, s = low_funded, None
            elif d == "data":
                hit, s = cls == "Unclassified", None
            elif d == "none":
                continue
            else:
                s = score(code, d)
                hit = s is not None and s >= DRIVER and cls != "Unclassified"
            if hit:
                actions.append({"id": a["id"], "title": a["title"].format(**fill), "detail": a["detail"].format(**fill),
                                "agencies": a["agencies"], "basis": a["basis"], "driver": d, "driver_score": None if s is None else round(s, 1)})
        # strongest drivers first; the funding and data actions after them
        actions.sort(key=lambda a: -(a["driver_score"] if a["driver_score"] is not None else -1))
        if not actions:
            m = next(a for a in ACTIONS if a["id"] == "maintain")
            actions.append({"id": m["id"], "title": m["title"], "detail": m["detail"], "agencies": m["agencies"], "basis": m["basis"],
                            "driver": "none", "driver_score": None})

        tier_id, tier_label, tier_text = TIERS[cls]
        c = score(code, "C")
        watch = cls == "Lower Priority" and c is not None and c >= WATCH
        flags = {k: (score(code, ind) or 0) >= DRIVER for k, ind in (("poverty", "C1"), ("weak_housing", "C2"), ("surge", "A4"), ("flood", "A3"), ("exposure", "B"))}
        lead = actions[0]
        headline = ("Priority unknown until the data gap is filled" if cls == "Unclassified"
                    else f"{tier_label}: {lead['title'][0].lower()}{lead['title'][1:]}")
        regions.append({
            "region_psgc": code, "region_short": p["region_short"], "region_name": p["region_name"],
            "priority_rank": p["priority_rank"], "priority_score": None if p["priority_score"] is None else round(p["priority_score"], 1),
            "priority_classification": cls,
            "tier": {"id": tier_id, "label": tier_label, "text": tier_text},
            "vulnerability_watch": watch,
            "watch_text": (f"Vulnerability scores {c:.0f} of 100, among the highest of all regions. Few storms reach it, but a strong one would hit "
                           f"families who struggle to recover: keep cash aid and shelter plans ready.") if watch else None,
            "headline": headline,
            "drivers": drivers, "actions": actions, "flags": flags,
            "planning": {"families": None if families is None else round(families), "family_reference_year": fr.get("family_reference_year"),
                         "families_near_typhoons_per_year": None if raw(code, "B1") is None else round(raw(code, "B1")),
                         "poor_families": None if not families or poor_pct is None else round(families * poor_pct / 100),
                         "poverty_pct": poor_pct, "weak_housing_pct": None if weak_pct is None else round(weak_pct, 1),
                         "households_weak_housing": None if not families or weak_pct is None else round(families * weak_pct / 100),
                         "surge_zone_pct": None if surge_pct is None else round(surge_pct, 1)},
            "funding": {"fiscal_year": fy, "per_family_php": None if fr.get("funding_per_family_php") is None else round(fr["funding_per_family_php"]),
                        "rank_lowest_first": fund_rank.get(code), "regions_compared": len(ranked),
                        "lowest_third": bool(fr.get("relatively_low_funded")), "gap_flag": low_funded},
            "confidence": confidence(p, sens.get(code)),
        })

    return {
        "schema_version": SCHEMA_VERSION, "data_class": "guidance", "model_version": head["model_version"],
        "calculation_timestamp": head["calculation_timestamp"], "disclaimer": DISCLAIMER,
        "rules": {"driver_min_score": DRIVER, "strong_driver_min_score": STRONG, "vulnerability_watch_min_score": WATCH,
                  "thresholds": cfg["thresholds"],
                  "notes": [f"A factor or indicator drives a region's risk when it scores {DRIVER} or more of 100 (about the top 40% of regions).",
                            "Each driver points to the actions named for it in the README's factor table and policy recommendations 3-4.",
                            "Tier follows the priority class; a Lower Priority region with vulnerability of 90 or more is flagged for watch.",
                            "Confidence: High if the class changed in 5% or fewer of the 42 tested versions and the rank moved 3 places or fewer; "
                            "Medium up to 10% and 5 places; otherwise Low.",
                            "Planning figures use PSA 2023 families with the region's poverty and weak-housing shares. They size preparation and are "
                            "not forecasts of people affected.",
                            "Storm windows count back from when the storm centre first comes within 100 km of the region.",
                            "Regions are triaged by the simulated storm's risk to them (Very high or High: act now; Moderate: prepare; "
                            "Low: monitor, or outside the storm's reach below 1 of 100). The long-run priority above sets each region's "
                            "background actions and its exposure and vulnerability."]},
        "decisions": DECISIONS,
        "agencies": [{"id": a, "name": n, "role": r} for a, n, r in AGENCIES],
        "regions": regions,
        "storm_stages": STAGES, "conditions": [{"id": k, "text": v} for k, v in CONDITIONS.items()],
        "storm_tiers": STORM_TIERS,
    }


def schema() -> dict:
    S, N, I, B = {"type": "string"}, {"type": "number"}, {"type": "integer"}, {"type": "boolean"}
    null = lambda t: {"anyOf": [t, {"type": "null"}]}
    arr = lambda t: {"type": "array", "items": t}
    obj = lambda p, req=None: {"type": "object", "properties": p, "required": list(p) if req is None else req}
    agency = {"type": "string", "enum": [a for a, _, _ in AGENCIES]}
    cond = {"type": "string", "enum": list(CONDITIONS)}
    cls = {"type": "string", "enum": ["High Priority", "Moderate Priority", "Lower Priority", "Unclassified"]}
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": "decision",
            "description": "GET /api/decision = data/ui/decision/guide.json (risk/decision.py). Advisory guidance: what to do, where, who leads and by when",
            **obj({
                "schema_version": S, "data_class": {"type": "string", "enum": ["guidance"]}, "model_version": S, "calculation_timestamp": S,
                "disclaimer": S,
                "rules": obj({"driver_min_score": N, "strong_driver_min_score": N, "vulnerability_watch_min_score": N,
                              "thresholds": {"type": "object", "additionalProperties": N}, "notes": arr(S)}),
                "decisions": arr(obj({"id": {"type": "string", "enum": ["prepare", "respond", "fund"]}, "question": S, "use": S,
                                      "users": arr(S), "page": S})),
                "agencies": arr(obj({"id": agency, "name": S, "role": S})),
                "regions": arr(obj({
                    "region_psgc": S, "region_short": S, "region_name": S, "priority_rank": null(I), "priority_score": null(N),
                    "priority_classification": cls,
                    "tier": obj({"id": {"type": "string", "enum": ["act-first", "plan", "maintain", "data-gap"]}, "label": S, "text": S}),
                    "vulnerability_watch": B, "watch_text": null(S), "headline": S,
                    "drivers": arr(obj({"factor_id": {"type": "string", "enum": list("ABCD")}, "name": S, "score": N, "strong": B})),
                    "actions": arr(obj({"id": S, "title": S, "detail": S, "agencies": arr(agency), "basis": S, "driver": S, "driver_score": null(N)})),
                    "flags": obj({k: B for k in ["poverty", "weak_housing", "surge", "flood", "exposure"]}),
                    "planning": obj({"families": null(I), "family_reference_year": null(I), "families_near_typhoons_per_year": null(I),
                                     "poor_families": null(I), "poverty_pct": null(N), "weak_housing_pct": null(N),
                                     "households_weak_housing": null(I), "surge_zone_pct": null(N)}),
                    "funding": obj({"fiscal_year": I, "per_family_php": null(I), "rank_lowest_first": null(I), "regions_compared": I,
                                    "lowest_third": B, "gap_flag": B}),
                    "confidence": obj({"level": {"type": "string", "enum": ["High", "Medium", "Low", "Not rated"]},
                                       "largest_rank_shift": null(I), "class_change_pct": null(N), "variants": null(I), "text": S}),
                })),
                "storm_stages": arr(obj({"id": S, "hours_before": N, "label": S,
                                         "actions": arr(obj({"id": S, "title": S, "agencies": arr(agency), "when": arr(cond)}))})),
                "conditions": arr(obj({"id": cond, "text": S})),
                "storm_tiers": arr(obj({"id": {"type": "string", "enum": [t["id"] for t in STORM_TIERS]}, "label": S,
                                        "levels": arr({"type": "string", "enum": ["Very high", "High", "Moderate", "Low"]}),
                                        "min_score": N, "text": S})),
            })}


def main() -> None:
    import jsonschema

    doc = build()
    jsonschema.validate(doc, schema())
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "guide.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    SCHEMA_OUT.write_text(json.dumps(schema(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for r in doc["regions"]:
        print(f"  {r['priority_rank'] or '-':>2} {r['region_short']:<12} {r['tier']['label']:<18} {r['confidence']['level']:<9} "
              f"{', '.join(a['id'] for a in r['actions'])}{'  [watch]' if r['vulnerability_watch'] else ''}")


if __name__ == "__main__":
    main()
