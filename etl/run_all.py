"""Run the ETL in order.

    python -m etl.run_all                 # steps 1-11, using files already in data/raw
    python -m etl.run_all --download      # also step 0
    python -m etl.run_all --from 5        # steps 5-11
    python -m etl.run_all --only 5
"""
import argparse
import importlib

STEPS = {0: "s00_acquire", 1: "s01_boundaries", 2: "s02_poverty", 3: "s03_ibtracs", 4: "s04_noah",
         5: "s05_dromic", 6: "s06_aid_validation", 7: "s07_ndrrmf",
         8: "s08_redcross510", 9: "s09_assemble", 10: "s10_validate",
         11: "s11_ui_storms"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--from", dest="start", type=int, default=1, choices=STEPS)
    ap.add_argument("--only", type=int, choices=STEPS)
    a = ap.parse_args()
    if a.only is not None:
        chosen = [a.only]
    else:
        chosen = [s for s in STEPS if s >= a.start or (s == 0 and a.download)]
    for n in chosen:
        print(f"[{n}] {STEPS[n]}", flush=True)
        step = importlib.import_module(f"etl.{STEPS[n]}")
        step.main([]) if n == 0 else step.main()


if __name__ == "__main__":
    main()
