"""Build data/charts.js: manual chart images + geometry for drawing the reading path.

For every figure in tools/chart_spec.json:
  - fit each axis (page coordinate = a + b * value) by least squares on the tick labels
    printed on the page, and stop if any fit is poor (> 1.5 pt off) or has < 3 ticks;
  - find each panel's frame from the chart's grid lines inside the panel's y band;
  - render the chart area as a WebP image (embedded as base64; data/ is git-ignored
    because the images come from the export-controlled manual).

  python tools/build_charts.py --pdf1 "<Dash1 dash1-1-250.pdf>" --pdf2 "<Dash1 dash1-251-558.pdf>" [--pylib <dir with PyMuPDF>]
"""
import argparse
import base64
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NUM = re.compile(r"[-+−]?\d+(\.\d+)?$")


def groups(words, dir_):
    """Cluster numeric tick words into candidate axes. Y: same right edge; X: same centre y."""
    out = []
    for w in words:
        key = w["x1"] if dir_ == "Y" else w["cy"]
        for g in out:
            if abs(g["key"] - key) <= 3:
                g["w"].append(w); g["key"] = sum((v["x1"] if dir_ == "Y" else v["cy"]) for v in g["w"]) / len(g["w"])
                break
        else:
            out.append({"key": key, "w": [w]})
    return out


def fit_axis(words, spec, name, fig):
    lo, hi = spec["band"]
    vlo, vhi = spec["vals"]
    perp = "cy" if spec["dir"] == "Y" else "cx"
    cand = [w for w in words if lo <= w[perp] <= hi and vlo <= w["v"] <= vhi]
    gs = [g for g in groups(cand, spec["dir"]) if len({w["v"] for w in g["w"]}) >= 3]
    if not gs:
        raise SystemExit(f"{fig}/{name}: no tick group found")
    pick = spec["pick"]
    g = (min if pick in ("left", "upper") else max)(gs, key=lambda g: g["key"])
    pos = "cy" if spec["dir"] == "Y" else "cx"
    xs = [w["v"] for w in g["w"]]; ys = [w[pos] for w in g["w"]]
    n = len(xs); mx = sum(xs) / n; my = sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    a = my - b * mx
    err = max(abs(a + b * x - y) for x, y in zip(xs, ys))
    if err > 1.5:
        raise SystemExit(f"{fig}/{name}: poor axis fit, max error {err:.2f} pt ({sorted(set(xs))})")
    return {"dir": spec["dir"], "a": round(a, 4), "b": round(b, 6), "unit": spec.get("unit", ""), "ticks": len(xs), "err": round(err, 2)}


def panel_box(lines, band):
    lo, hi = band
    hs = [l for l in lines if l["h"] and lo <= l["y0"] <= hi and l["x1"] - l["x0"] > 120]
    vs = [l for l in lines if not l["h"] and l["y1"] - l["y0"] > 120 and l["y0"] >= lo - 2 and l["y1"] <= hi + 2]
    if not hs or not vs:
        raise SystemExit(f"no grid found in band {band}")
    return [round(min(l["x0"] for l in hs), 2), round(min(l["y0"] for l in hs), 2),
            round(max(l["x1"] for l in hs), 2), round(max(l["y0"] for l in hs), 2)]


def page_data(page):
    words = []
    for x0, y0, x1, y1, t, *_ in page.get_text("words"):
        t = t.replace("−", "-")
        if NUM.match(t):
            words.append({"v": float(t), "x0": x0, "x1": x1, "cx": (x0 + x1) / 2, "cy": (y0 + y1) / 2})
    lines = []
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                p, q = it[1], it[2]
                if abs(p.y - q.y) < 0.6:
                    lines.append({"h": True, "x0": min(p.x, q.x), "x1": max(p.x, q.x), "y0": p.y, "y1": p.y})
                elif abs(p.x - q.x) < 0.6:
                    lines.append({"h": False, "x0": p.x, "x1": p.x, "y0": min(p.y, q.y), "y1": max(p.y, q.y)})
            elif it[0] == "re":
                r = it[1]
                lines.append({"h": True, "x0": r.x0, "x1": r.x1, "y0": r.y0, "y1": r.y0})
                lines.append({"h": True, "x0": r.x0, "x1": r.x1, "y0": r.y1, "y1": r.y1})
                lines.append({"h": False, "x0": r.x0, "x1": r.x0, "y0": r.y0, "y1": r.y1})
                lines.append({"h": False, "x0": r.x1, "x1": r.x1, "y0": r.y0, "y1": r.y1})
    return words, lines


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf1", required=True); ap.add_argument("--pdf2", required=True)
    ap.add_argument("--pylib"); ap.add_argument("--zoom", type=float, default=2.4); ap.add_argument("--quality", type=int, default=62)
    args = ap.parse_args()
    if args.pylib:
        sys.path.insert(0, args.pylib)
    import warnings; warnings.filterwarnings("ignore")
    import fitz
    from PIL import Image

    spec = json.load(open(os.path.join(ROOT, "tools", "chart_spec.json"), encoding="utf-8"))
    docs = {"d1": fitz.open(args.pdf1), "d2": fitz.open(args.pdf2)}
    figs, total = {}, 0
    for fid, f in spec["figures"].items():
        page = docs[f["pdf"]][f["page"] - 1]
        words, lines = page_data(page)
        axes = {n: fit_axis(words, a, n, fid) for n, a in f["axes"].items()}
        panels = {n: panel_box(lines, p["band"]) for n, p in f["panels"].items()}
        x0 = max(0, min(b[0] for b in panels.values()) - 46); x1 = min(page.rect.width, max(b[2] for b in panels.values()) + 46)
        y0 = max(0, min(b[1] for b in panels.values()) - 26); y1 = min(page.rect.height, max(b[3] for b in panels.values()) + 30)
        clip = fitz.Rect(x0, y0, x1, y1)
        pix = page.get_pixmap(matrix=fitz.Matrix(args.zoom, args.zoom), clip=clip, alpha=False)
        im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        buf = io.BytesIO(); im.save(buf, "WEBP", quality=args.quality, method=6)
        total += buf.tell()
        figs[fid] = {"title": f["title"], "box": [round(v, 2) for v in (x0, y0, x1, y1)], "panels": panels, "axes": axes,
                     "img": "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()}
        print(f"{fid:8s} p{f['pdf']}-{f['page']:<3d} {len(buf.getvalue())//1024:4d} KB  " +
              "  ".join(f"{n}:{a['ticks']}t/{a['err']}pt" for n, a in axes.items()))
    tables = {}
    for t, (fid, tpl) in spec["tables"].items():
        tables[t] = dict(spec["templates"][tpl], fig=fid)
    out = os.path.join(ROOT, "data", "charts.js")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("window.TOLD_CHARTS=" + json.dumps({"figures": figs, "tables": tables}, separators=(",", ":")) + ";\n")
    print(f"wrote {out}: {len(figs)} figures, {len(tables)} tables, images {total/1e6:.2f} MB")


if __name__ == "__main__":
    main()
