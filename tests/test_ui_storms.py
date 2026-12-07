import json

import numpy as np
import pandas as pd
import pytest

from etl.config import CLEAN, DATA
from etl.s11_ui_storms import category, circle_ring, destination, quadrant_ring

UI = DATA / "ui"
INDEX = json.loads((UI / "storms_index.json").read_text(encoding="utf-8"))


def km(a, b):
    """Great-circle distance between two [lon, lat] points."""
    (x1, y1), (x2, y2) = np.radians(a), np.radians(b)
    h = np.sin((y2 - y1) / 2) ** 2 + np.cos(y1) * np.cos(y2) * np.sin((x2 - x1) / 2) ** 2
    return 2 * 6371 * np.arcsin(np.sqrt(h))


@pytest.mark.parametrize("kph, code", [(61, "TD"), (62, "TS"), (88, "TS"), (89, "STS"), (117, "STS"), (118, "TY"), (184, "TY"), (185, "STY"),
                                       (float("nan"), None)])
def test_pagasa_scale(kph, code):
    assert category(kph) == code


def test_quadrant_ring():
    ring = quadrant_ring(125, 11, [200, 150, 100, 50])
    assert ring[0] == ring[-1]
    # 45 degrees into each quadrant: NE, SE, SW, NW
    assert [round(km([125, 11], ring[7 * q + 3])) for q in range(4)] == pytest.approx([200, 150, 100, 50], abs=1)
    ne, sw = ring[3], ring[17]
    assert ne[0] > 125 and ne[1] > 11 and sw[0] < 125 and sw[1] < 11
    assert quadrant_ring(125, 11, [0, 0, 0, 0]) is None


def test_jma_circle_reaches_both_radii():
    ring = circle_ring(125, 11, 8, 300, 200)  # longer side to the north
    north, south = max(ring, key=lambda p: p[1]), min(ring, key=lambda p: p[1])
    assert km([125, 11], north) == pytest.approx(300, abs=2) and km([125, 11], south) == pytest.approx(200, abs=2)


def test_destination_one_degree_north():
    assert destination(125, 10, np.array([0]), np.array([111.195]))[0] == [125, 11]


def test_every_storm_file_is_complete():
    assert len(list((UI / "storms").iterdir())) == len(INDEX["storms"])
    for s in INDEX["storms"]:
        d = json.loads((UI / "storms" / f"{s['sid']}.json").read_text(encoding="utf-8"))
        n = s["n_points"]
        series = ["time", "hours", "lon", "lat", "wind_kph", "category", "pressure_hpa", "speed_kph", "heading_deg", "outer_radius_km"]
        assert all(len(d[k]) == n for k in series) and all(len(r) == n for r in d["rings"].values()), s["sid"]
        assert d["hours"] == sorted(set(d["hours"])), s["sid"]
        assert all(0 < w < 330 for w in d["wind_kph"] if w is not None), s["sid"]


def test_haiyan_agrees_with_the_risk_data():
    s = next(x for x in INDEX["storms"] if x["local_name"] == "Yolanda")
    assert (s["name"], s["season"], s["peak_category"], s["size_source"]) == ("Haiyan", 2013, "STY", "JTWC")
    ours = pd.read_parquet(CLEAN / "storm_region_event.parquet").query("sid == @s['sid'] and crossed")
    assert set(s["crossed_regions"]) == set(ours.region_psgc) and "0800000000" in s["crossed_regions"]
