"""Read individual fund releases from DBM "Status of NDRRMF" PDFs.

The annex tables have no ruled rows. Each release has a SARO number (DBM release order) printed at the
vertical centre of its block, so text lines are assigned to the SARO they are centred on.
"""
import re

import pdfplumber

SARO = re.compile(r"SB?AR[OQ]-?(?:BMB-[A-Z]|LGRCB|NCR)-\d\d-\d+")
# Page furniture that falls inside the purpose and disaster columns
FURNITURE = re.compile(r"Page \d+ of \d+|TOTAL|GRAND|APPROVED|AUGMENTATION")
# The regular programme only: Marawi, earthquake aid and the People's Survival Fund have their own annexes
PROGRAMME = re.compile(r"FY (\d{4}) National Disaster Risk Reduction and Management Program")
COLUMNS = {"IMPLEMENTING": "agency", "SARO": "saro", "DATE": "date", "BENEFICIARY": "beneficiary",
           "PURPOSE": "purpose", "TYPHOON/": "disaster", "MOOE": "mooe", "CO": "co", "TOTAL": "total"}
# Letters dropped by the PDF font
REPAIRS = {"Rol y": "Rolly", "Cordil era": "Cordillera", "fol ow": "follow", "Vil a": "Villa", "il ion": "illion"}


def peso(text: str) -> float | None:
    s = re.sub(r"[^\d.()-]", "", text)
    if not re.search(r"\d", s):
        return 0.0 if "-" in s else None
    value = float(re.sub(r"[()-]", "", s))
    return -value if s.startswith("(") else value


def tidy(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    for bad, good in REPAIRS.items():
        text = text.replace(bad, good)
    return text


def one_text_layer(page):
    """The 2023 file carries an OCR copy (Arial) on top of the original text (Calibri)."""
    fonts = [c["fontname"] for c in page.chars]
    if sum("Calibri" in f for f in fonts) > 300 and sum("Arial" in f for f in fonts) > 300:
        return page.filter(lambda o: o["object_type"] != "char" or "Arial" not in o["fontname"])
    return page


def column_bounds(page) -> tuple[dict, float] | None:
    for table in page.find_tables():
        cells = [c for r in table.rows[:2] for c in r.cells if c]
        bounds, bottom = {}, 0
        for c in cells:
            words = (page.crop(c, strict=False).extract_text() or "").upper().split()
            if words and words[0] in COLUMNS:
                name = "op_approval" if words[0] == "DATE" and len(words) > 1 else COLUMNS[words[0]]
                bounds[name] = (c[0], c[2])
                bottom = max(bottom, c[3])
        if {"saro", "purpose", "total"} <= set(bounds):
            return bounds, bottom
    return None


def lines_in(words: list[dict], bounds: tuple[float, float]) -> list[tuple[float, str]]:
    """Words of one column grouped into (y, text) lines."""
    inside = sorted((w for w in words if bounds[0] <= (w["x0"] + w["x1"]) / 2 < bounds[1]), key=lambda w: w["y"])
    lines: list[list[dict]] = []
    for w in inside:
        if lines and abs(lines[-1][0]["y"] - w["y"]) < 3:
            lines[-1].append(w)
        else:
            lines.append([w])
    return [(sum(w["y"] for w in ln) / len(ln), " ".join(w["text"] for w in sorted(ln, key=lambda w: w["x0"])))
            for ln in lines]


def assign(lines: list[tuple[float, str]], anchors: list[float], optional: bool) -> list[str]:
    """Split ordered lines into consecutive groups, each centred as closely as possible on its anchor."""
    n, m = len(lines), len(anchors)
    inf = float("inf")
    cost = [[inf] * (m + 1) for _ in range(n + 1)]
    back = [[0] * (m + 1) for _ in range(n + 1)]
    cost[0][0] = 0.0
    for j in range(1, m + 1):
        for i in range(n + 1):
            for k in range(i + 1):
                if cost[k][j - 1] == inf:
                    continue
                if k == i:
                    step = 8.0 if optional else 500.0  # empty cell
                else:
                    step = abs((lines[k][0] + lines[i - 1][0]) / 2 - anchors[j - 1])
                    gaps = [b[0] - a[0] for a, b in zip(lines[k:i], lines[k + 1:i])]
                    step += sum(max(0.0, g - 13) * 3 for g in gaps)  # rows of one cell are evenly spaced
                if cost[k][j - 1] + step < cost[i][j]:
                    cost[i][j], back[i][j] = cost[k][j - 1] + step, k
    groups, i = [], n
    for j in range(m, 0, -1):
        k = back[i][j]
        groups.append(tidy(" ".join(t for _, t in lines[k:i])))
        i = k
    return groups[::-1]


def at(words, bounds, y, reach=5.5) -> str:
    hit = [w for w in words if bounds[0] <= (w["x0"] + w["x1"]) / 2 < bounds[1] and abs(w["y"] - y) < reach]
    return " ".join(w["text"] for w in sorted(hit, key=lambda w: w["x0"]))


def read_report(path) -> tuple[list[dict], dict[str, float]]:
    """Return releases and, per programme year, the total releases printed in the report."""
    releases, printed = [], {}
    with pdfplumber.open(path) as pdf:
        for number, page in enumerate(pdf.pages, 1):
            page = one_text_layer(page)
            text = page.extract_text(x_tolerance=1.5) or ""
            head = re.sub(r"\s+", " ", text)
            m = PROGRAMME.search(head[:400])
            if not m:
                continue
            programme = f"FY{m[1]}" + (" CA" if re.search(r"Program, ?CA", head[:400]) else "")
            found = column_bounds(page)
            if found is None:
                t = re.search(r"Less: ?Releases(.*)", text)  # MOOE, CO, total, footnote mark
                if t and programme not in printed:
                    printed[programme] = peso(re.findall(r"\d{1,3}(?:,\d{3})+", t[1])[-1])
                continue
            bounds, bottom = found
            words = page.extract_words(x_tolerance=1.0, y_tolerance=2)
            for w in words:
                w["y"] = (w["top"] + w["bottom"]) / 2
            words = [w for w in words if bottom < w["y"] < page.height - 22]
            saros = [(y, t) for y, t in lines_in(words, bounds["saro"]) if SARO.search(t.replace(" ", ""))]
            if not saros:
                continue
            anchors = [y for y, _ in saros]
            # Agency headings and subtotals share the page; they are never in the purpose column
            purposes = assign([ln for ln in lines_in(words, bounds["purpose"]) if not FURNITURE.search(ln[1])],
                              anchors, optional=False)
            dis = [ln for ln in lines_in(words, bounds["disaster"]) if not FURNITURE.search(ln[1])]
            disasters = assign(dis, anchors, optional=True)
            # A purpose can run over from the previous page
            run_on = re.match(r"(P ?\d.*?) (?=To cover|To support|Release of)", purposes[0])
            if run_on and releases:
                releases[-1]["purpose"] += " " + run_on[1]
                purposes[0] = purposes[0][run_on.end():]
            for (y, saro), purpose, disaster in zip(saros, purposes, disasters):
                releases.append({
                    "file": path.name, "page": number, "programme": programme,
                    "agency": tidy(at(words, bounds["agency"], y, 9)),
                    "saro": SARO.search(saro.replace(" ", ""))[0].replace("SARQ", "SARO"),
                    "date_text": tidy(at(words, bounds["date"], y)),
                    "purpose": purpose, "disaster": disaster,
                    "mooe_php": peso(at(words, bounds["mooe"], y)) or 0.0,
                    "co_php": peso(at(words, bounds["co"], y)) or 0.0,
                    "total_php": peso(at(words, bounds["total"], y)),
                })
    return releases, printed
