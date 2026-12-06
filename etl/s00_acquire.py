"""Step 0: direct downloads of the open datasets.

    python -m etl.s00_acquire            # everything
    python -m etl.s00_acquire base       # IBTrACS, boundaries, HDX impact table, DBM NDRRMF reports
    python -m etl.s00_acquire surge4     # one UP NOAH layer (or flood100)

DROMIC reports are downloaded by hand into data/raw/dromic/terminal/<year>/.
"""
import sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import requests
from requests.adapters import HTTPAdapter
from urllib3.util import Retry

from etl.config import (BOUNDARIES_URL, HDX_IMPACT_URL, IBTRACS_URL, NDRRMF_FILES, NDRRMF_URL, NOAH_LAYERS, NOAH_REPO,
                        RAW)
from etl.io_utils import download, record_sources

BASE_FILES = [
    (IBTRACS_URL, RAW / "ibtracs" / "ibtracs.WP.list.v04r01.csv", "NOAA IBTrACS v04r01", "NOAA open data"),
    (BOUNDARIES_URL, RAW / "boundaries" / "phl_admin_boundaries.gdb.zip", "OCHA COD-AB Philippines (PSA/NAMRIA)", "CC BY-IGO"),
    (HDX_IMPACT_URL, RAW / "aid_validation" / "hdx" / "typhoon_impacts_2014_2020.xlsx", "Netherlands Red Cross 510 via HDX", "CC BY"),
    *[(NDRRMF_URL + f, RAW / "ndrrmf_releases" / f.split("/")[-1], "DBM Status of NDRRMF", "Philippine government publication")
      for f in NDRRMF_FILES],
]


def acquire_base() -> None:
    entries = []
    for url, dest, source, licence in BASE_FILES:
        print(f"{dest.name}", flush=True)
        download(url, dest)
        entries.append({"path": dest, "source": source, "url": url, "licence": licence})
    record_sources(entries)


def acquire_noah(layer: str) -> None:
    cfg = NOAH_LAYERS[layer]
    api = f"https://huggingface.co/api/datasets/{NOAH_REPO}/tree/main/{quote(cfg['remote'])}"
    with requests.Session() as session:
        session.mount("https://", HTTPAdapter(max_retries=Retry(total=6, backoff_factor=2, status_forcelist=[429, 502, 503])))
        r = session.get(api, timeout=60)
    r.raise_for_status()
    files = [f for f in r.json() if f["type"] == "file" and f["path"].lower().endswith(".zip")]
    print(f"{layer}: {len(files)} files, {sum(f['size'] for f in files) / 1e9:.2f} GB", flush=True)

    def fetch(f):
        url = f"https://huggingface.co/datasets/{NOAH_REPO}/resolve/main/{quote(f['path'])}"
        dest = download(url, cfg["local"] / f["path"].split("/")[-1], f["size"])
        print(f"  {layer} {dest.name}", flush=True)
        return {"path": dest, "source": "UP NOAH via BetterGov.PH", "url": url, "licence": "ODbL"}

    with ThreadPoolExecutor(4) as pool:
        entries = list(pool.map(fetch, files))
    record_sources(entries)


def main(targets: list[str]) -> None:
    for t in targets or ["base", "surge4", "flood100"]:
        acquire_base() if t == "base" else acquire_noah(t)


if __name__ == "__main__":
    main(sys.argv[1:])
