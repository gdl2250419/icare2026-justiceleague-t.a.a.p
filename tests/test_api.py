"""The read-only API returns the backend's own files, unchanged, and nothing else."""
import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import jsonschema
import pytest

from api.server import MODEL_FILES, Handler, Server, model_folder, ui_folder

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = {**{p.name.removesuffix(".schema.json"): p for p in (model_folder() / "schemas").glob("*.schema.json")},
           **{p.name.removesuffix(".schema.json"): p for p in (ROOT / "api" / "schemas").glob("*.schema.json")}}


@pytest.fixture(scope="module")
def base():
    server = Server(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def get(url, headers=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {})) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


@pytest.mark.parametrize("name, file", [*MODEL_FILES.items(), ("regions", None), ("storms", None)])
def test_returns_backend_file_byte_for_byte(base, name, file):
    path = model_folder() / file if file else ui_folder() / ("regions.geojson" if name == "regions" else "storms_index.json")
    status, headers, body = get(f"{base}/api/{name}")
    assert status == 200
    assert body == path.read_bytes()
    assert headers["Access-Control-Allow-Origin"] == "*"
    assert headers["Content-Type"].startswith("application/json")


def test_storm_file(base):
    sid = "2013306N07162"  # Haiyan (Yolanda)
    status, _, body = get(f"{base}/api/storms/{sid}")
    assert status == 200
    assert body == (ui_folder() / "storms" / f"{sid}.json").read_bytes()


def test_simulation_files(base):
    status, _, body = get(f"{base}/api/simulation")
    assert status == 200 and body == (ui_folder() / "simulation" / "index.json").read_bytes()
    status, _, body = get(f"{base}/api/simulation/amihan-moderate-sty")
    assert status == 200 and body == (ui_folder() / "simulation" / "amihan-moderate-sty.json").read_bytes()
    status, _, body = get(f"{base}/api/simulation/analogs")
    assert status == 200 and body == (ui_folder() / "simulation" / "analogs.json").read_bytes()


def test_decision_guide(base):
    status, _, body = get(f"{base}/api/decision")
    assert status == 200 and body == (ui_folder() / "decision" / "guide.json").read_bytes()


@pytest.mark.parametrize("path", ["/api/storms/../../risk/config", "/api/storms/notanid", "/api/nothing", "/etc/passwd", "/api/storms/2013306N07162/x",
                                  "/api/simulation/index", "/api/simulation/../storms_index", "/api/simulation/east-slow-ty", "/api/simulation/central-moderate-ty"])
def test_unknown_paths_are_404(base, path):
    status, _, body = get(base + path)
    assert status == 404
    assert json.loads(body)["error"] == "not_found"


def test_etag_revalidation(base):
    _, headers, _ = get(f"{base}/api/priority")
    status, _, body = get(f"{base}/api/priority", {"If-None-Match": headers["ETag"]})
    assert status == 304 and body == b""


def test_health(base):
    status, _, body = get(f"{base}/api/health")
    doc = json.loads(body)
    assert status == 200 and doc["status"] == "ok"
    jsonschema.validate(doc, json.loads(SCHEMAS["health"].read_text(encoding="utf-8")))


@pytest.mark.parametrize("name, schema", [("priority", "regional_priority"), ("factors", "factor_results"), ("indicators", "indicator_results"),
                                          ("funding", "funding_comparison"), ("methodology", "methodology"), ("validation", "validation_report"),
                                          ("regions", "regions"), ("storms", "storms_index"), ("storms/2013306N07162", "storm"),
                                          ("simulation", "simulation_index"), ("simulation/bagwis-fast-sts", "simulation"), ("decision", "decision")])
def test_responses_match_the_contract(base, name, schema):
    """The front end's types are generated from these schemas (frontend/tools/contract.mjs)."""
    _, _, body = get(f"{base}/api/{name}")
    jsonschema.validate(json.loads(body), json.loads(SCHEMAS[schema].read_text(encoding="utf-8")))


def test_missing_output_is_reported_not_invented(base, tmp_path, monkeypatch):
    monkeypatch.setenv("ICARE_OUTPUTS", str(tmp_path))
    status, _, body = get(f"{base}/api/priority")
    assert status == 404 and json.loads(body)["error"] == "not_built"
    assert json.loads(get(f"{base}/api/health")[2])["status"] == "incomplete"


def test_many_parallel_requests_are_all_answered(base):
    # a page loads 7-9 endpoints at once; none may be refused (the default backlog of 5 was too small)
    from concurrent.futures import ThreadPoolExecutor
    paths = [f"{base}/api/{n}" for n in [*MODEL_FILES, "regions", "storms", "health"]] * 3
    with ThreadPoolExecutor(max_workers=len(paths)) as pool:
        statuses = [s for s, _, _ in pool.map(get, paths)]
    assert statuses == [200] * len(paths)
