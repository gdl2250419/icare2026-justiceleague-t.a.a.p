"""Paths, projections and cleaning thresholds shared by every ETL step."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
RAW = DATA / "raw"
REFERENCE = DATA / "reference"
INTERIM = DATA / "interim"
CLEAN = DATA / "clean"

N_REGIONS = 18

# Projections
CRS_GEO = "EPSG:4326"
CRS_METRIC = "EPSG:32651"      # UTM 51N: all areas and distances
CRS_EQUAL_AREA = "EPSG:6933"   # only used to cross-check areas

# Poverty
POVERTY_YEAR = 2023

# IBTrACS
SEASON_MIN, SEASON_MAX = 1980, 2025     # 2026 is incomplete
BUFFER_KM = 100
WIND_1MIN_TO_10MIN = 0.93               # applied to USA_WIND only
KT_TO_KPH = 1.852
TYPHOON_KT = 64
# USA_WIND covers 89.8% of 6-hourly PAR points (WMO_WIND: 57.1%). The gaps are weak systems, so the
# gate is 85% coverage plus no gap where WMO_WIND reports typhoon strength.
MIN_USA_WIND_COVERAGE = 0.85
MAX_INTERP_HOURS = 6
# Philippine Area of Responsibility, as (lon, lat)
PAR_COORDS = [(115, 5), (115, 15), (120, 21), (120, 25), (135, 25), (135, 5)]

# UP NOAH
NOAH_CELL_M = 30
NOAH_LAYERS = {
    "flood100": {"remote": "Flood/100yr", "local": RAW / "noah" / "flood_100yr", "field": "Var"},
    "surge4": {"remote": "Storm Surge/StormSurgeAdvisory4", "local": RAW / "noah" / "surge_ssa4", "field": "HAZ"},
}
HAZARD_CLASSES = {1: "low", 2: "medium", 3: "high"}

# Download locations
NOAH_REPO = "bettergovph/project-noah-hazard-maps"
IBTRACS_URL = (
    "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/"
    "v04r01/access/csv/ibtracs.WP.list.v04r01.csv"
)
BOUNDARIES_URL = (
    "https://data.humdata.org/dataset/caf116df-f984-4deb-85ca-41b349d3f313/resource/"
    "3fa0dbcf-e07d-4506-9821-ba15baa6da07/download/phl_admin_boundaries.gdb.zip"
)
HDX_IMPACT_URL = (
    "https://data.humdata.org/dataset/7579a8b1-0112-4447-8753-2dc64e246b12/resource/"
    "70fb3b7a-078c-40c7-b601-0b265a6c71df/download/typhonn-impacts.xlsx"
)
# Direct file links. The November files are the latest of their year for which a direct link was found.
NDRRMF_URL = "https://www.dbm.gov.ph/wp-content/uploads/e-Fund_Releases/"
NDRRMF_FILES = [
    "NDRRMF2020/FY-2020-NDRRMF-as-of-November-30-2020.pdf",
    "NDRRMF2021/FY-2021-NDRRMF-as-of-December-31-2021.pdf",
    "NDRRMF2022/FY-2022-NDRRMF-Status-as-of-November-30-2022.pdf",
    "NDRRMF2023/FY-2023-NDRRMF-Status-as-of-December-31-2023.pdf",
    "NDRRMF2024/FY-2024-NDRRMF-Status-as-of-December-31-2024.pdf",
    "NDRRMF2025/NDRRMF-Status-as-of-November-30-2025.pdf",
]
