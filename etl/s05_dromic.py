"""Step 5: regional impact and cost of assistance from DSWD DROMIC terminal reports.

Reports are listed in data/reference/dromic_events.csv. Province rows are the base, so Negros
provinces reach NIR. A table that fails its arithmetic checks can be typed into
dromic_manual_entries.csv (province rows plus a GRAND TOTAL row), which replaces the parsed table.
"""
import itertools
import re
import sys

import docx
import pandas as pd
import pdfplumber

from etl.config import INTERIM, RAW, REFERENCE
from etl.io_utils import record_sources, write_clean
from etl.regions import UnknownRegion, dim_region, normalise, province_pcode, province_regions, to_psgc_region

TERMINAL = RAW / "dromic" / "terminal"
EVENTS = REFERENCE / "dromic_events.csv"
MANUAL = REFERENCE / "dromic_manual_entries.csv"
# Errors printed in the source itself. A problem containing the reviewed 'match' text becomes a note; values stay as printed
SOURCE_ISSUES = REFERENCE / "dromic_source_issues.csv"
TOLERANCE = 1.0
NCR = "1300000000"

# table -> printed columns; None marks a column we do not keep
TABLES = {
    "affected": [None, "affected_families", "affected_persons"],
    "inside": [None, None, "inside_families", None, "inside_persons", None],
    "outside": ["outside_families", None, "outside_persons", None],
    "houses": ["houses_damaged", "houses_total_damaged", "houses_partial_damaged"],
    "aid": ["aid_dswd_php", "aid_lgu_php", "aid_ngo_php", "aid_other_php", "aid_total_php"],
}
REQUIRED = ["affected", "aid"]
OUTPUT = ["affected_families", "affected_persons", "displaced_families_cum", "displaced_persons_cum",
          "houses_total_damaged", "houses_partial_damaged",
          "aid_dswd_php", "aid_lgu_php", "aid_ngo_php", "aid_other_php", "aid_total_php"]


class CheckFailed(ValueError):
    pass


def to_number(text: str) -> float:
    """'-' is a printed zero. Anything unreadable raises rather than becoming zero."""
    s = re.sub(r"[₱,\s]", "", text)
    if s in {"-", "–", "—"}:
        return 0.0
    return float(s)


def join_split_decimals(cells: list[str]) -> list[str]:
    """Some PDFs push the last centavo digit into its own cell: '7,382,268.8', '1'."""
    out: list[str] = []
    for c in cells:
        if out and re.fullmatch(r"\d", c) and re.fullmatch(r"[\d,]+\.\d", out[-1]):
            out[-1] += c
        else:
            out.append(c)
    return out


def classify(header: str) -> str | None:
    h = re.sub(r"\s+", " ", header.upper())
    if "COST OF ASSISTANCE" in h:
        return "aid"
    if "DAMAGED HOUSES" in h:
        return "houses"
    if "SEX" in h or "MALE" in h or "SECTOR" in h:
        return None
    if "INSIDE EC" in h:
        return "inside"
    if "OUTSIDE EC" in h:
        return "outside"
    if "NUMBER OF AFFECTED" in h:
        return "affected"
    return None


def pdf_tables(path):
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            yield from page.extract_tables()


def docx_tables(path):
    for t in docx.Document(str(path)).tables:
        rows = []
        for r in t.rows:
            # Merged cells repeat the same element; keep it once and blank the repeats
            seen, cells = set(), []
            for c in r.cells:
                cells.append(None if c._tc in seen else c.text.strip())
                seen.add(c._tc)
            # A merged label is a region or province; mark towns the way the PDFs do (label in column 0)
            if len(cells) > 1 and cells[0] == "" and cells[1]:
                cells = [cells[1], None, *cells[2:]]
            elif len(cells) > 1 and cells[0] and cells[1] is None:
                cells = ["", cells[0], *cells[2:]]
            rows.append(cells)
        yield rows


def extract(path) -> dict[str, list[dict]]:
    """Return rows per table: label, values, and whether the layout marks it as an upper-level row."""
    out: dict[str, list[dict]] = {}
    tables = docx_tables(path) if path.suffix.lower() == ".docx" else pdf_tables(path)
    for table in tables:
        kind = classify(" ".join(c for r in table[:5] for c in r if c))
        if kind is None:
            continue
        width = len(TABLES[kind])
        for r in table:
            cells = join_split_decimals([c.replace("\n", " ").strip() for c in r if c and c.strip()])
            if len(cells) != width + 1:
                continue
            try:
                values = [to_number(c) for c in cells[1:]]
            except ValueError:
                continue  # header row
            out.setdefault(kind, []).append(
                {"label": cells[0], "values": values, "level": "upper" if r[0] == "" else "town"})
    # Indented layouts put region and province labels in the second column. Flat layouts give no level.
    for rows in out.values():
        if not any(d["level"] == "upper" for d in rows):
            for d in rows:
                d["level"] = None
    return out


def add(rows) -> list[float]:
    return [sum(v) for v in zip(*(r["values"] for r in rows))]


def close(a, b) -> bool:
    return all(abs(x - y) <= TOLERANCE for x, y in zip(a, b))


def region_code(label: str) -> str | None:
    if normalise(label) == "METRO MANILA":  # printed as NCR's only province
        return None
    try:
        return to_psgc_region(label)
    except UnknownRegion:
        return None


def province_code(label: str) -> str | None:
    try:
        return province_pcode(label)
    except UnknownRegion:
        return None


def pick_provinces(rows: list[dict], region: dict) -> list[dict]:
    """Choose the province rows of one printed region; they must add up to its total."""
    cands = [r for r in rows if r["level"] != "town" and province_code(r["label"])]
    if close(add(cands) if cands else [0.0] * len(region["values"]), region["values"]):
        return cands
    # A town can share a province's name: find the subset that adds up
    if len(cands) <= 14:
        for drop in range(1, len(cands)):
            for out in itertools.combinations(range(len(cands)), drop):
                keep = [c for i, c in enumerate(cands) if i not in out]
                if close(add(keep), region["values"]):
                    return keep
    got = add(cands) if cands else None
    raise CheckFailed(f"{region['label']}: provinces {[c['label'] for c in cands]} give {got}, printed {region['values']}")


def parse_table(kind: str, rows: list[dict]) -> tuple[list[dict], list[str]]:
    """Return province rows and a list of problems."""
    problems = []
    total = next((r for r in rows if normalise(r["label"]) == "GRAND TOTAL"), None)
    if total is None:
        return [], [f"{kind}: no GRAND TOTAL row"]
    blocks = []
    for r in rows:
        if r is total:
            continue
        if r["level"] != "town" and region_code(r["label"]):
            blocks.append((r, []))
        elif blocks:
            blocks[-1][1].append(r)
    if not close(add([b[0] for b in blocks]), total["values"]) if blocks else any(total["values"]):
        problems.append(f"{kind}: regions {add([b[0] for b in blocks]) if blocks else None} != GRAND TOTAL {total['values']}")
    provinces = []
    for region, inner in blocks:
        if region_code(region["label"]) == NCR:  # no provinces, and cities are sometimes listed directly
            provinces.append({**region, "label": "Metro Manila"})
            continue
        try:
            provinces += pick_provinces(inner, region)
        except CheckFailed as e:
            problems.append(f"{kind}: {e}")
    return provinces, problems


def row_checks(kind: str, rows: list[dict]) -> list[str]:
    bad = []
    for r in rows:
        v = r["values"]
        if kind == "aid" and abs(sum(v[:4]) - v[4]) > TOLERANCE:
            bad.append(f"aid: {r['label']} sources {sum(v[:4]):.2f} != total {v[4]:.2f}")
        if kind == "houses" and abs(v[1] + v[2] - v[0]) > TOLERANCE:
            bad.append(f"houses: {r['label']} {v[1]} + {v[2]} != {v[0]}")
    return bad


def manual_rows(report_id: str, kind: str) -> list[dict]:
    m = pd.read_csv(MANUAL, dtype={"report_id": str})
    m = m[(m.report_id == report_id) & (m.table == kind)]
    cols = [f"col{i}" for i in range(1, 6)]
    width = sum(c is not None for c in TABLES[kind])
    return [{"label": r.province, "values": [float(r[c]) for c in cols[:width]]} for _, r in m.iterrows()]


def process_report(ev) -> tuple[pd.DataFrame, list[str]]:
    raw = extract(TERMINAL / ev.file)
    known = pd.read_csv(SOURCE_ISSUES)
    known = [(k.table, k.match) for k in known[known.report_id == ev.report_id].itertuples()]
    problems, frames, methods = [], [], set()
    for kind, columns in TABLES.items():
        keep = [(i, c) for i, c in enumerate(columns) if c]
        typed = manual_rows(ev.report_id, kind)
        if typed:
            total = [r for r in typed if normalise(r["label"]) == "GRAND TOTAL"]
            rows = [r for r in typed if normalise(r["label"]) != "GRAND TOTAL"]
            if len(total) != 1 or not close(add(rows), total[0]["values"]):
                problems.append(f"{kind}: manual rows do not add up to their GRAND TOTAL")
            keep = list(enumerate(c for c in columns if c))
            methods.add("manual")
        elif kind in raw:
            rows, issues = parse_table(kind, raw[kind])
            problems += issues
            methods.add("parsed")
        else:
            (problems if kind in REQUIRED else []).append(f"{kind}: table not found")
            if kind not in REQUIRED:
                print(f"    note: no '{kind}' table")
            continue
        problems += row_checks(kind, rows)
        recs = [{"region_psgc": province_regions()[province_pcode(r["label"])],
                 **{c: r["values"][i] for i, c in keep}} for r in rows]
        # Regions not listed in a table that exists had no recorded impact in it
        df = pd.DataFrame(recs, columns=["region_psgc", *(c for _, c in keep)]).groupby("region_psgc").sum()
        frames.append(df.reindex(dim_region().region_psgc, fill_value=0.0))
    excused = [p for p in problems if any(p.startswith(f"{t}: ") and m in p for t, m in known)]
    for p in excused:
        print(f"    known source issue: {p}")
    problems = [p for p in problems if p not in excused]
    if not frames:
        return pd.DataFrame(), problems
    df = pd.concat(frames, axis=1)
    for unit in ("families", "persons"):
        parts = [c for c in (f"inside_{unit}", f"outside_{unit}") if c in df]
        df[f"displaced_{unit}_cum"] = df[parts].sum(axis=1) if parts else pd.NA
    df = df.reindex(columns=OUTPUT).reset_index()
    df.insert(0, "report_id", ev.report_id)
    df["event_year"] = int(ev.event_year)
    df["sids"] = ev.sids
    df["is_terminal"] = ev.is_terminal == "1"
    df["entry_method"] = "+".join(sorted(methods))
    df["listed"] = df[OUTPUT].fillna(0).ne(0).any(axis=1)
    return df, problems


def main() -> None:
    events = pd.read_csv(EVENTS, dtype=str, keep_default_na=False)
    if not events.report_id.is_unique:
        raise SystemExit("dromic_events.csv: report_id must be unique")
    frames, failures, sources = [], {}, []
    for ev in events[events.include == "1"].itertuples():
        print(f"  {ev.report_id}")
        df, problems = process_report(ev)
        if problems:
            failures[ev.report_id] = problems
            print(*(f"    FAILED {p}" for p in problems), sep="\n")
        else:
            frames.append(df)
            sources.append({"path": TERMINAL / ev.file, "source": "DSWD DROMIC terminal report",
                            "url": ev.source_url, "licence": "Philippine government public document"})
    INTERIM.mkdir(parents=True, exist_ok=True)
    (INTERIM / "dromic_failures.txt").write_text(
        "\n".join(f"{k}: {p}" for k, v in failures.items() for p in v), encoding="utf-8")
    if failures:
        print(f"  {len(failures)} report(s) failed and were left out", file=sys.stderr)
    if not frames:
        raise SystemExit("No DROMIC report passed its checks")
    record_sources(sources)
    out = pd.concat(frames, ignore_index=True)
    # Regions with nothing recorded in any table are not rows for that report
    out = out[out.listed].drop(columns="listed")
    counts = OUTPUT[:6]
    out[counts] = out[counts].astype("Float64").round().astype("Int64")
    write_clean(out, "dromic_region_event.parquet")
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
