"""File helpers: checksums, resumable downloads, the source manifest, parquet output."""
import csv
import hashlib
from datetime import date
from pathlib import Path

import requests

from etl.config import CLEAN, REFERENCE, ROOT

MANIFEST = REFERENCE / "source_manifest.csv"
MANIFEST_FIELDS = ["file", "source", "url", "licence", "retrieved", "bytes", "sha256"]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: Path, expected_bytes: int | None = None, attempts: int = 4) -> Path:
    """Download to dest, resuming a partial file. Completed files are not fetched again."""
    if dest.exists() and (expected_bytes is None or dest.stat().st_size == expected_bytes):
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    for attempt in range(1, attempts + 1):
        try:
            have = part.stat().st_size if part.exists() else 0
            headers = {"Range": f"bytes={have}-"} if have else {}
            with requests.get(url, headers=headers, stream=True, timeout=60) as r:
                if r.status_code != 416:  # 416: the partial file is already complete
                    r.raise_for_status()
                    with open(part, "ab" if r.status_code == 206 else "wb") as f:
                        for chunk in r.iter_content(1 << 20):
                            f.write(chunk)
            size = part.stat().st_size
            if expected_bytes is not None and size != expected_bytes:
                if size > expected_bytes:
                    part.unlink()
                raise OSError(f"{dest.name}: got {size} bytes, expected {expected_bytes}")
            part.replace(dest)
            return dest
        except (requests.RequestException, OSError) as e:
            print(f"  attempt {attempt}/{attempts} failed for {dest.name}: {e}", flush=True)
            if attempt == attempts:
                raise
    return dest


def record_sources(entries: list[dict]) -> None:
    """Add or update manifest rows. Each entry needs: path, source, url, licence."""
    rows = {}
    if MANIFEST.exists():
        with open(MANIFEST, newline="", encoding="utf-8") as f:
            rows = {r["file"]: r for r in csv.DictReader(f)}
    for e in entries:
        path = Path(e["path"])
        key = path.relative_to(ROOT).as_posix()
        digest = sha256(path)
        if key in rows and rows[key]["sha256"] == digest:
            continue
        rows[key] = {
            "file": key, "source": e["source"], "url": e["url"], "licence": e["licence"],
            "retrieved": date.today().isoformat(), "bytes": path.stat().st_size, "sha256": digest,
        }
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    with open(MANIFEST, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, MANIFEST_FIELDS)
        w.writeheader()
        w.writerows(rows[k] for k in sorted(rows))


def write_clean(df, name: str) -> Path:
    """Write a DataFrame or GeoDataFrame to data/clean/."""
    CLEAN.mkdir(parents=True, exist_ok=True)
    path = CLEAN / name
    df.to_parquet(path, index=False, compression="zstd")
    print(f"  wrote {path.relative_to(ROOT).as_posix()}: {len(df)} rows, {path.stat().st_size / 1e3:.0f} KB")
    return path
