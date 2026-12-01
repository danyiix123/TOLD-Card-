"""Export the C-130H TOLD workbook into a JSON bundle for the TOLD card app.

The app evaluates the workbook's own Calc-sheet formulas (no re-implementation),
so this script exports:
  - every formula of the Calc sheet,
  - the Fleet sheet and the Inputs sheet (labels + default values),
  - only the DB-sheet rows that the formulas actually reference,
  - optionally the cached Calc values (for the engine regression test).

Usage:
  python export_workbook.py <workbook.xlsx> <out.json> [--with-cache]
"""
import json
import re
import sys
import warnings

import openpyxl
from openpyxl.utils import column_index_from_string

warnings.filterwarnings("ignore")

RANGE_RE = re.compile(r"(?:'([^']+)'|([A-Za-z]+))!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?")


def main():
    src, out = sys.argv[1], sys.argv[2]
    with_cache = "--with-cache" in sys.argv
    wb = openpyxl.load_workbook(src)
    wbv = openpyxl.load_workbook(src, data_only=True) if with_cache else None

    calc = wb["Calc"]
    formulas, values, cache = {}, {}, {}
    # step names (column A) for the "how was this computed" trace; never used by formulas
    labels = {str(r): calc.cell(r, 1).value for r in range(1, calc.max_row + 1)
              if isinstance(calc.cell(r, 1).value, str)}
    needed = {}  # sheet -> set(rows)
    for row in calc.iter_rows():
        for c in row:
            v = c.value
            if v is None:
                continue
            if isinstance(v, str) and v.startswith("="):
                formulas[c.coordinate] = v
                for m in RANGE_RE.finditer(v):
                    sheet = m.group(1) or m.group(2)
                    if not sheet.startswith("DB "):
                        continue
                    r1, r2 = int(m.group(4)), int(m.group(6) or m.group(4))
                    needed.setdefault(sheet, set()).update(range(r1, r2 + 1))
                if with_cache:
                    cache[c.coordinate] = wbv["Calc"][c.coordinate].value
            elif c.column_letter != "A":
                values[c.coordinate] = v

    db = {}
    for sheet, rows in sorted(needed.items()):
        ws = wb[sheet]
        maxc = ws.max_column
        data = {}
        for r in sorted(rows):
            vals = [ws.cell(r, col).value for col in range(1, maxc + 1)]
            vals = [round(x, 6) if isinstance(x, float) else x for x in vals]
            while vals and vals[-1] is None:
                vals.pop()
            data[r] = vals
        db[sheet] = data

    def sheet_cells(name, cols):
        ws = wb[name]
        cells = {}
        for row in ws.iter_rows():
            for c in row:
                if c.value is not None and c.column_letter in cols:
                    cells[c.coordinate] = c.value
        return cells

    inputs = []
    ws = wb["Inputs"]
    for r in range(1, ws.max_row + 1):
        a, b, c = (ws.cell(r, k).value for k in (1, 2, 3))
        if a is None and b is None:
            continue
        inputs.append({"row": r, "section": a, "label": b, "value": c})
    validations = {}
    for dv in ws.data_validations.dataValidation:
        for rng in str(dv.sqref).split():
            validations[rng] = [x.strip() for x in (dv.formula1 or "").strip('"').split(",")]

    bundle = {
        "source": src.replace("\\", "/").split("/")[-1],
        "formulas": formulas,
        "values": values,
        "labels": labels,
        "fleet": sheet_cells("Fleet", "ABCDEFG"),
        "inputs": inputs,
        "validations": validations,
        "db": db,
    }
    if with_cache:
        bundle["cache"] = cache
    with open(out, "w", encoding="utf-8") as f:
        json.dump(bundle, f, separators=(",", ":"), default=str)
    # browser copy (same data, no test cache) next to the JSON: data/workbook.js
    if out.endswith(".json") and not with_cache:
        js = out[: -len(".json")] + ".js"
        with open(js, "w", encoding="utf-8") as f:
            f.write("window.TOLD_DATA=" + json.dumps(bundle, separators=(",", ":"), default=str) + ";\n")
        print("wrote", js)
    print(f"formulas {len(formulas)}  db sheets {len(db)}  db rows {sum(len(v) for v in db.values())}")


if __name__ == "__main__":
    main()
