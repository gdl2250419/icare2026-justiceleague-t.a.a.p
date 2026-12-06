"""Step 7: national budget releases for disasters, from DBM "Status of NDRRMF" reports.

Amounts and text come from the PDFs. What each release was for (hazard, storms, phase, regions) is read from its
purpose text and kept in data/reference/ndrrmf_release_tags.csv. Quick Response Fund (QRF) top-ups are stand-by
money for any disaster, so they are never counted as typhoon money or given to a region.
"""
import re

import pandas as pd

from etl.config import NDRRMF_FILES, NDRRMF_URL, RAW, REFERENCE
from etl.io_utils import record_sources, write_clean
from etl.ndrrmf_extract import read_report
from etl.regions import to_psgc_region

TAGS = REFERENCE / "ndrrmf_release_tags.csv"
HAZARDS = {"typhoon", "typhoon_and_other", "other_hazard", "not_stated"}
PHASES = {"response", "recovery", "response_and_recovery", "preparedness", "not_stated"}
QRF = re.compile(r"Quick Response Fund|\bQRF\b")


def extract() -> pd.DataFrame:
    rows, sources = [], []
    for relative in NDRRMF_FILES:
        path = RAW / "ndrrmf_releases" / relative.split("/")[-1]
        releases, printed = read_report(path)
        df = pd.DataFrame(releases)
        totals = df.groupby("programme").total_php.sum()
        if df.total_php.isna().any() or set(totals.index) != set(printed):
            raise ValueError(f"{path.name}: unreadable amount or missing annex")
        for programme, total in totals.items():
            if abs(total - printed[programme]) > 1:
                raise ValueError(f"{path.name} {programme}: rows sum to {total:,.0f}, printed {printed[programme]:,.0f}")
        if ((df.mooe_php + df.co_php - df.total_php).abs() > 1).any():
            raise ValueError(f"{path.name}: MOOE + CO does not equal the total")
        df["printed_programme_total_php"] = df.programme.map(printed)
        rows.append(df)
        sources.append({"path": path, "source": "DBM Status of NDRRMF", "url": NDRRMF_URL + relative,
                        "licence": "Philippine government publication"})
    record_sources(sources)
    df = pd.concat(rows, ignore_index=True)
    # One SARO can carry several releases, so number the repeats
    n = df.groupby("saro").cumcount()
    df.insert(0, "release_id", df.saro + n.map(lambda i: f"/{i + 1}" if i else ""))
    df["saro_date"] = pd.to_datetime(df.date_text, format="mixed", dayfirst=False).dt.date
    return df.drop(columns="date_text")


def tag(df: pd.DataFrame) -> pd.DataFrame:
    tags = pd.read_csv(TAGS, dtype=str, keep_default_na=False)
    df["is_qrf"] = df.purpose.str.contains(QRF)
    need = set(df[~df.is_qrf].release_id)
    if need != set(tags.release_id) or not tags.release_id.is_unique:
        raise ValueError(f"{TAGS.name} does not match the releases: {need ^ set(tags.release_id)}")
    if not set(tags.hazard) <= HAZARDS or not set(tags.phase) <= PHASES:
        raise ValueError(f"{TAGS.name}: unknown hazard or phase")
    df = df.merge(tags, on="release_id", how="left", validate="one_to_one")
    df.loc[df.is_qrf, ["hazard", "phase"]] = ["not_stated", "response"]
    df[["storms", "regions_named", "note"]] = df[["storms", "regions_named", "note"]].fillna("")
    codes = df.regions_named.map(lambda s: [to_psgc_region(x) for x in s.split(";") if x])
    df["n_regions_named"] = codes.map(len).astype("int16")
    df["regions_named_psgc"] = codes.map(";".join)
    # Only a release that names exactly one region belongs to a region. Shared amounts are not split.
    df["region_psgc"] = codes.map(lambda c: c[0] if len(c) == 1 else None)
    df["region_scope"] = df.n_regions_named.map(lambda n: {0: "not_stated", 1: "single"}.get(n, "multiple"))
    return df


def main() -> None:
    df = tag(extract())
    write_clean(df, "ndrrmf_releases.parquet")
    summary = df.groupby(["is_qrf", "hazard", "region_scope"]).total_php.agg(["count", "sum"])
    print((summary.assign(sum=summary["sum"] / 1e6)).round(1).rename(columns={"sum": "PHP million"}).to_string())


if __name__ == "__main__":
    main()
