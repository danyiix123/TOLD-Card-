"""Developer aid for writing tools/chart_spec.json: for each given PDF page, print the tick
rows (horizontal axes), tick columns (vertical axes), thick vertical lines (BASELINE
markers), grid frames, and the workbook tables drawn on that page with their column values.

  python tools/survey_pages.py --pdf1 ... --pdf2 ... --pylib ... --wb <workbook.xlsx> d1:154 d1:104 ...
"""
import argparse
import re
import sys
import warnings

warnings.filterwarnings("ignore")
NUM = re.compile(r"[-+]?\d+(\.\d+)?$")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf1"); ap.add_argument("--pdf2"); ap.add_argument("--pylib"); ap.add_argument("--wb")
    ap.add_argument("pages", nargs="+")
    a = ap.parse_args()
    sys.path.insert(0, a.pylib)
    import fitz
    import openpyxl
    sys.path.insert(0, __file__.rsplit("\\", 1)[0].rsplit("/", 1)[0])
    from build_charts import page_data, groups

    wb = openpyxl.load_workbook(a.wb)
    idx = {r[0]: r for r in wb["DB Index"].iter_rows(min_row=3, values_only=True) if r[0]}
    docs = {"d1": fitz.open(a.pdf1), "d2": fitz.open(a.pdf2)}
    for spec in a.pages:
        pdf, p = spec.split(":"); p = int(p)
        page = docs[pdf][p - 1]
        words, lines = page_data(page)
        allw = page.get_text("words")
        cap = [w[4] for w in allw if w[4].startswith("(Sheet")] + [w[4] + " " + allw[i + 1][4] for i, w in enumerate(allw[:-1]) if w[4] == "Figure"]
        print(f"===== {pdf}:{p}  {' '.join(cap[-2:])}")
        print("  X rows:")
        for g in sorted(groups(words, "X"), key=lambda g: g["key"]):
            if len(g["w"]) >= 3:
                print(f"    y={g['key']:.1f}: " + " ".join(f"{w['v']:g}@{w['cx']:.0f}" for w in sorted(g["w"], key=lambda w: w["cx"])))
        print("  Y cols:")
        for g in sorted(groups(words, "Y"), key=lambda g: g["key"]):
            if len(g["w"]) >= 3:
                print(f"    x2={g['key']:.1f}: " + " ".join(f"{w['v']:g}@{w['cy']:.0f}" for w in sorted(g["w"], key=lambda w: w["cy"])))
        thick = sorted({round(l["x0"], 1) for l in lines if not l["h"] and l["y1"] - l["y0"] > 150})
        print("  long vertical lines x:", thick)
        hs = sorted({round(l["y0"], 1) for l in lines if l["h"] and l["x1"] - l["x0"] > 200})
        print("  long horizontal lines y:", hs[:3], "...", hs[-3:], f"({len(hs)})")
        txt = [f"{w[4]}@{(w[0]+w[2])/2:.0f},{(w[1]+w[3])/2:.0f}" for w in allw if w[4].isupper() and len(w[4]) >= 2 and 150 < w[1] < 760]
        print("  words:", " ".join(txt)[:900])
    print("===== tables")
    for t, r in idx.items():
        if any(t.startswith("T" + s) for s in []):
            pass
    print("(use --wb DB Index for column values)")


if __name__ == "__main__":
    main()
