"""Independent reference: evaluate the workbook with pycel (a separate Excel formula
evaluator) for every scenario in scenarios.json, writing the key Calc outputs to JSON.
The Node test (crosscheck.test.js) then compares the app engine against these values.

  python pycel_reference.py <workbook.xlsx> scenarios.json pycel_out.json
"""
import json
import sys
import warnings

warnings.filterwarnings("ignore")
from pycel import ExcelCompiler  # noqa: E402

CELLS = ["B11", "B15", "B17", "B18", "B35", "B36", "B37", "B52", "B56", "B70", "B81", "B85", "B99", "B110", "B114", "B128",
         "B136", "B141", "B146", "B153", "B156", "B159", "B162", "B165", "B169", "B188", "B209", "B210", "B249", "B286",
         "B301", "B309", "B321", "B339", "B350", "B367", "B375", "B389", "B392", "B409", "B412", "B413", "B416", "B420",
         "B425", "B442", "B445", "B452", "B457", "B460", "B461", "B467", "B470", "B473", "B476", "B479", "B482", "B485",
         "B501", "B517", "B533", "B549", "B565", "B581"]


def main():
    wbpath, scen_path, out_path = sys.argv[1:4]
    scenarios = json.load(open(scen_path, encoding="utf-8"))
    xl = ExcelCompiler(filename=wbpath, cycles=False)
    base = {}
    for r in range(5, 42):
        base[f"C{r}"] = xl.evaluate(f"Inputs!C{r}")
    # pycel only resets cells already in its cell map; anything loaded later arrives
    # with Excel's cached value. Load every Calc formula cell first, and force a full
    # recalculate() per scenario so no stale cached value can leak into the results.
    import openpyxl
    calc = openpyxl.load_workbook(wbpath)["Calc"]
    every = [c.coordinate for row in calc.iter_rows() for c in row
             if isinstance(c.value, str) and c.value.startswith("=")]
    for a in every:
        xl.evaluate(f"Calc!{a}")
    results = []
    for sc in scenarios:
        vals = dict(base)
        vals.update(sc["set"])
        for addr, v in vals.items():
            xl.set_value(f"Inputs!{addr}", v if v is not None else None)
        xl.recalculate()
        out = {}
        for c in CELLS:
            v = xl.evaluate(f"Calc!{c}")
            if hasattr(v, "item"):
                v = v.item()
            out[c] = v if isinstance(v, (int, float, str)) or v is None else str(v)
        results.append({"name": sc["name"], "inputs": vals, "out": out})
        print("done", sc["name"], flush=True)
    json.dump(results, open(out_path, "w", encoding="utf-8"), indent=1, default=str)


if __name__ == "__main__":
    main()
