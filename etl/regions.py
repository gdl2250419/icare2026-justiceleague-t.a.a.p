"""Map any region or province spelling to a canonical 10-digit PSGC region code.

Matching is exact after normalisation. There is no fuzzy matching, because
"Region I", "Region II" and "Region XI" are too similar. Unknown names raise.
"""
import re
import unicodedata
from functools import lru_cache

import pandas as pd

from etl.config import N_REGIONS, REFERENCE


class UnknownRegion(KeyError):
    pass


def normalise(name: str) -> str:
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode()
    s = re.sub(r"[^A-Z0-9]+", " ", s.upper())
    return re.sub(r"\s+", " ", s).strip()


def dim_region() -> pd.DataFrame:
    df = pd.read_csv(REFERENCE / "psgc_regions.csv", dtype=str)
    assert len(df) == N_REGIONS and df.region_psgc.is_unique
    return df


@lru_cache
def _lookup(filename: str, value: str) -> dict[str, str]:
    df = pd.read_csv(REFERENCE / filename, dtype=str)
    keys = df["alias"].map(normalise)
    clash = df.assign(k=keys).groupby("k")[value].nunique()
    if (clash > 1).any():
        raise ValueError(f"{filename}: alias maps to two codes: {list(clash[clash > 1].index)}")
    return dict(zip(keys, df[value]))


def province_pcode(name: str) -> str:
    """Province (or district/HUC) name -> boundary-file admin-2 code."""
    try:
        return _lookup("province_aliases.csv", "province_pcode")[normalise(name)]
    except KeyError:
        raise UnknownRegion(f"Unknown province {name!r}: add it to province_aliases.csv") from None


@lru_cache
def province_regions() -> dict[str, str]:
    df = pd.read_csv(REFERENCE / "province_region.csv", dtype=str)
    return dict(zip(df.province_pcode, df.region_psgc))


def to_psgc_region(name: str | None = None, province: str | None = None) -> str:
    """Province wins when given, so older sources land in NIR correctly."""
    if province is not None:
        return province_regions()[province_pcode(province)]
    try:
        return _lookup("region_aliases.csv", "region_psgc")[normalise(name)]
    except KeyError:
        raise UnknownRegion(f"Unknown region {name!r}: add it to region_aliases.csv") from None


def complete_regions(df: pd.DataFrame) -> pd.DataFrame:
    """Left-join one-row-per-region data onto the 18 canonical regions."""
    out = dim_region()[["region_psgc"]].merge(df, on="region_psgc", how="left", validate="one_to_one")
    unknown = set(df.region_psgc) - set(out.region_psgc)
    if unknown or len(out) != N_REGIONS:
        raise ValueError(f"Region merge lost or added rows: {unknown}")
    return out
