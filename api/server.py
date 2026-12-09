"""Read-only HTTP/JSON API over the backend's own output files (Python standard library only).

    python -m api.server                 # http://127.0.0.1:8000
    python -m api.server --port 8010

The backend is a batch pipeline: `python -m etl.run_all` and `python -m risk.run` write JSON files. This server only
reads those files and returns them byte for byte. It never recomputes, rounds, renames or fills in a value, so the
backend stays the single source of truth. Rebuild the backend and the next request returns the new files.

Endpoints (all GET, all JSON):

| Path                       | File                                                        |
|----------------------------|-------------------------------------------------------------|
| /api/health                | built here: model version, timestamp, file availability     |
| /api/priority              | outputs/typhoon_risk/v<model>/regional_priority.json        |
| /api/factors               | .../factor_results.json                                     |
| /api/indicators            | .../indicator_results.json                                  |
| /api/funding               | .../funding_comparison.json                                 |
| /api/methodology           | .../methodology.json                                        |
| /api/validation            | .../validation_report.json                                  |
| /api/regions               | data/ui/regions.geojson                                     |
| /api/storms                | data/ui/storms_index.json                                   |
| /api/storms/<sid>          | data/ui/storms/<sid>.json                                   |
| /api/simulation            | data/ui/simulation/index.json (HYPOTHETICAL storms)         |
| /api/simulation/<scenario> | data/ui/simulation/<scenario>.json (risk/simulation.py)     |
| /api/simulation/analogs    | data/ui/simulation/analogs.json (HISTORICAL past storms)    |
| /api/decision              | data/ui/decision/guide.json (advisory guidance, risk/decision.py) |

Settings (environment): ICARE_API_HOST (127.0.0.1), ICARE_API_PORT (8000), ICARE_CORS_ORIGIN (*),
ICARE_OUTPUTS (model output folder; default from risk/config.json), ICARE_UI_DATA (default data/ui).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SID = re.compile(r"^[0-9]{7}[NS][0-9]{5}$")  # IBTrACS storm id, e.g. 2013306N07162
SCENARIO = re.compile(r"^(amihan|bagwis)-(slow|moderate|fast)-(sts|ty|sty)$")  # simulated storms, risk/simulation.py

MODEL_FILES = {
    "priority": "regional_priority.json",
    "factors": "factor_results.json",
    "indicators": "indicator_results.json",
    "funding": "funding_comparison.json",
    "methodology": "methodology.json",
    "validation": "validation_report.json",
}


def model_folder() -> Path:
    """Same rule as risk/run.py: outputs/typhoon_risk/v<model_version>."""
    if os.environ.get("ICARE_OUTPUTS"):
        return Path(os.environ["ICARE_OUTPUTS"])
    cfg = json.loads((ROOT / "risk" / "config.json").read_text(encoding="utf-8"))
    return ROOT / "outputs" / "typhoon_risk" / f"v{cfg['model_version']}"


def ui_folder() -> Path:
    return Path(os.environ.get("ICARE_UI_DATA", ROOT / "data" / "ui"))


def resolve(path: str) -> Path | None:
    """Map a request path to a backend file, or None. Only fixed names and validated storm ids reach the disk."""
    parts = [p for p in path.split("?", 1)[0].split("/") if p]
    if len(parts) < 2 or parts[0] != "api":
        return None
    name = parts[1]
    if len(parts) == 2 and name in MODEL_FILES:
        return model_folder() / MODEL_FILES[name]
    if len(parts) == 2 and name == "regions":
        return ui_folder() / "regions.geojson"
    if len(parts) == 2 and name == "storms":
        return ui_folder() / "storms_index.json"
    if len(parts) == 3 and name == "storms" and SID.match(parts[2]):
        return ui_folder() / "storms" / f"{parts[2]}.json"
    if len(parts) == 2 and name == "simulation":
        return ui_folder() / "simulation" / "index.json"
    if len(parts) == 3 and name == "simulation" and parts[2] == "analogs":
        return ui_folder() / "simulation" / "analogs.json"
    if len(parts) == 3 and name == "simulation" and SCENARIO.match(parts[2]):
        return ui_folder() / "simulation" / f"{parts[2]}.json"
    if len(parts) == 2 and name == "decision":
        return ui_folder() / "decision" / "guide.json"
    return None


def health() -> dict:
    folder = model_folder()
    head = {}
    priority = folder / MODEL_FILES["priority"]
    if priority.exists():
        doc = json.loads(priority.read_text(encoding="utf-8"))
        head = {k: doc.get(k) for k in ("schema_version", "model_version", "calculation_timestamp")}
    files = {k: (folder / f).exists() for k, f in MODEL_FILES.items()}
    files["regions"] = (ui_folder() / "regions.geojson").exists()
    files["storms"] = (ui_folder() / "storms_index.json").exists()
    files["simulation"] = (ui_folder() / "simulation" / "index.json").exists()
    return {"status": "ok" if all(files.values()) else "incomplete", **head, "files": files}


class Handler(BaseHTTPRequestHandler):
    server_version = "icare-api/1.0"

    def _headers(self, status: int, length: int, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(length))
        self.send_header("Access-Control-Allow-Origin", os.environ.get("ICARE_CORS_ORIGIN", "*"))
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "If-None-Match")
        self.send_header("Access-Control-Expose-Headers", "ETag, Last-Modified")
        self.send_header("Cache-Control", "no-cache")  # always revalidate: a rebuilt backend shows up at once
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def _json(self, status: int, obj: dict, head_only: bool = False) -> None:
        body = json.dumps(obj).encode("utf-8")
        self._headers(status, len(body))
        if not head_only:
            self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # CORS preflight
        self._headers(HTTPStatus.NO_CONTENT, 0)

    def do_HEAD(self) -> None:
        self.do_GET(head_only=True)

    def do_GET(self, head_only: bool = False) -> None:
        path = self.path.split("?", 1)[0].rstrip("/")
        if path == "/api/health":
            return self._json(HTTPStatus.OK, health(), head_only)
        file = resolve(path)
        if file is None:
            return self._json(HTTPStatus.NOT_FOUND, {"error": "not_found", "path": path}, head_only)
        if not file.exists():
            # the route exists but the backend has not produced this file
            return self._json(HTTPStatus.NOT_FOUND, {"error": "not_built", "path": path,
                                                     "hint": "run python -m etl.run_all and python -m risk.run"}, head_only)
        stat = file.stat()
        etag = '"' + hashlib.sha1(f"{file}:{stat.st_mtime_ns}:{stat.st_size}".encode()).hexdigest()[:16] + '"'
        if self.headers.get("If-None-Match") == etag:
            self._headers(HTTPStatus.NOT_MODIFIED, 0, {"ETag": etag})
            return
        body = file.read_bytes()
        self._headers(HTTPStatus.OK, len(body), {"ETag": etag, "Last-Modified": self.date_time_string(int(stat.st_mtime))})
        if not head_only:
            self.wfile.write(body)

    def log_message(self, fmt: str, *args) -> None:  # one short line per request
        print(f"  {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")


class Server(ThreadingHTTPServer):
    """A page asks for 7-9 files at once; the default listen backlog of 5 makes Windows refuse the rest."""
    request_queue_size = 64
    daemon_threads = True


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--host", default=os.environ.get("ICARE_API_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("ICARE_API_PORT", "8000")))
    args = ap.parse_args()
    print(f"ICARE API on http://{args.host}:{args.port}/api  (model files: {model_folder()}, UI data: {ui_folder()})")
    Server((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
