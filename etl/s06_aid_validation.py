"""Step 6: independent figures to compare with DROMIC. Never added to DROMIC totals.

Holds the HDX 2014-2020 impact table. Its Region VI and VII rows are as printed, so they still include
the Negros provinces. DSWD Compendium and FTS files can be added under data/raw/aid_validation/.
"""
import pandas as pd

from etl.config import RAW
from etl.io_utils import write_clean
from etl.regions import UnknownRegion, normalise, to_psgc_region

HDX = RAW / "aid_validation" / "hdx" / "typhoon_impacts_2014_2020.xlsx"
SHEETS = {  # sheet -> {column position: metric}
    "People affected": {4: "affected_families", 5: "affected_persons"},
    "Damaged houses": {3: "houses_total_damaged", 4: "houses_partial_damaged"},
}


def region_or_total(label) -> str | None:
    n = normalise(label)
    if n in {"TOTAL", "GRAND TOTAL"}:
        return "PHL"
    if n == "METRO MANILA":
        return None
    try:
        return to_psgc_region(label)
    except UnknownRegion:
        return None  # province or town row


def main() -> None:
    frames = []
    for sheet, cols in SHEETS.items():
        raw = pd.read_excel(HDX, sheet_name=sheet, header=None)
        raw = raw[raw[0].notna() & pd.to_numeric(raw[1], errors="coerce").notna() & raw[2].notna()]
        raw = raw.assign(geo=raw[2].map(region_or_total)).dropna(subset="geo")
        for pos, metric in cols.items():
            frames.append(pd.DataFrame({
                "source": "HDX 510 (DROMIC 2014-2020)", "event": raw[0].astype(str).str.strip().str.title(),
                "year": raw[1].astype(int), "geo": raw.geo, "metric": metric,
                "value": pd.to_numeric(raw[pos], errors="coerce")}))
    out = pd.concat(frames, ignore_index=True).dropna(subset="value")
    write_clean(out, "aid_validation.parquet")


if __name__ == "__main__":
    main()
