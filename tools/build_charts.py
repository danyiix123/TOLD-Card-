"""Build data/charts.js: manual chart images + geometry for drawing the reading path.

For every figure in tools/chart_spec.json (made by tools/make_chart_spec.py):
  - resolve each axis to  coordinate = a + b * value  from the page itself:
      pick/band/vals : a group of printed tick labels (least squares)
      pts            : explicit points (pages whose labels are artwork, not text)
      row/win        : a correction-grid scale: its BASELINE marker (placed at the grid's
                       baseline value, taken from the workbook table where output = input)
                       plus the tick labels printed under the grid
      labels         : label words (YES/NO, ON/OFF ...) for two-state grids
    fits drop up to 3 outliers (labels whose minus sign is a separate glyph) and the build
    stops if the remaining fit is off by more than 2 pt;
  - find the chart frame from the grid lines;
  - render the figure (title block included) as a WebP image, embedded in base64.
data/ is git-ignored: the images come from the export-controlled manual.

  python tools/build_charts.py --pdf1 "<Dash1 dash1-1-250.pdf>" --pdf2 "<Dash1 dash1-251-558.pdf>" [--pylib <dir>]
"""
import argparse
import base64
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NUMTOK = re.compile(r"^[-−–]?(\d+(\.\d+)?|\.\d+)?$")


def merge_numbers(raw):
    """Join tokens of one printed number that the PDF splits ("2 0 3 0", "- 2 5", "1 . 0")."""
    toks = sorted(raw, key=lambda w: (round((w[1] + w[3]) / 2 / 2.0), w[0]))
    out, cur = [], None
    for x0, y0, x1, y1, t in toks:
        t = t.replace("−", "-").replace("–", "-")
        ok = bool(NUMTOK.match(t)) and t not in ("",)
        if cur and ok and abs((y0 + y1) / 2 - cur["cy"]) < 2.2 and x0 - cur["x1"] < 2.4 and not (t.startswith("-") and cur["t"]):
            cur["t"] += t; cur["x1"] = x1; cur["x0"] = min(cur["x0"], x0)
            continue
        if cur: out.append(cur)
        cur = {"t": t, "x0": x0, "x1": x1, "cy": (y0 + y1) / 2} if ok else None
    if cur: out.append(cur)
    words = []
    for c in out:
        try:
            v = float(c["t"])
        except ValueError:
            continue
        words.append({"v": v, "x0": c["x0"], "x1": c["x1"], "cx": (c["x0"] + c["x1"]) / 2, "cy": c["cy"], "t": c["t"]})
    return words


def groups(words, dir_):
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


def lsq(pts):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    n = len(xs); mx = sum(xs) / n; my = sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0: raise ValueError("degenerate fit")
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    a = my - b * mx
    return a, b, max(abs(a + b * x - y) for x, y in zip(xs, ys))


def robust(pts, keep=(), tol=2.0):
    """Least squares, dropping the worst non-kept point while the fit is poor (max 3 drops)."""
    pts = list(pts)
    for _ in range(4):
        a, b, err = lsq(pts)
        if err <= tol or len(pts) <= 2: return a, b, err, pts
        worst = max((p for p in pts if p not in keep), key=lambda p: abs(a + b * p[0] - p[1]), default=None)
        if worst is None: return a, b, err, pts
        pts.remove(worst)
        if len({p[0] for p in pts}) < 2: break
    a, b, err = lsq(pts)
    return a, b, err, pts


def page_data(page):
    raw = page.get_text("words")
    words = merge_numbers([w[:5] for w in raw])
    texts = [{"t": w[4], "cx": (w[0] + w[2]) / 2, "cy": (w[1] + w[3]) / 2} for w in raw]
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
                lines += [{"h": True, "x0": r.x0, "x1": r.x1, "y0": r.y0, "y1": r.y0}, {"h": True, "x0": r.x0, "x1": r.x1, "y0": r.y1, "y1": r.y1},
                          {"h": False, "x0": r.x0, "x1": r.x0, "y0": r.y0, "y1": r.y1}, {"h": False, "x0": r.x1, "x1": r.x1, "y0": r.y0, "y1": r.y1}]
    return words, texts, lines


def panel_box(lines, band, fid="", size=(612, 792)):
    lo, hi = band
    W, H = size
    # ignore anything outside the visible page (pages with a striped border extend past it)
    lines = [l for l in lines if l["x0"] >= 0 and l["x1"] <= W and l["y0"] >= 0 and l["y1"] <= H]
    hs = [l for l in lines if l["h"] and lo <= l["y0"] <= hi and l["x1"] - l["x0"] > 120]
    vs = [l for l in lines if not l["h"] and l["y1"] - l["y0"] > 120 and l["y0"] >= lo - 2 and l["y1"] <= hi + 2]
    if not hs or not vs:
        raise SystemExit(f"{fid}: no grid found in band {band}")
    # the grid's own lines share one start and one end: take the most common (start, end) pair,
    # which ignores tick marks, label rules and invisible layout lines
    def common(ls, a, b):
        cnt = {}
        for l in ls:
            k = (round(l[a]), round(l[b])); cnt[k] = cnt.get(k, 0) + 1
        best = max(cnt.items(), key=lambda kv: (kv[1], kv[0][1] - kv[0][0]))[0]
        return [l for l in ls if abs(l[a] - best[0]) <= 1.5 and abs(l[b] - best[1]) <= 1.5]
    hs = common(hs, "x0", "x1"); vs = common(vs, "y0", "y1")
    top = max(min(l["y0"] for l in hs), min(l["y0"] for l in vs))
    bot = min(max(l["y0"] for l in hs), max(l["y1"] for l in vs))
    return [round(min(l["x0"] for l in hs), 2), round(top, 2), round(max(l["x1"] for l in hs), 2), round(bot, 2)]


# ---------- workbook tables (for the baseline value of each correction grid) ----------
def table_info(bundle):
    cn = lambda s: sum((ord(ch) - 64) * 26 ** i for i, ch in enumerate(reversed(s)))
    info = {}
    for a, f in bundle["formulas"].items():
        if not a.startswith("H"): continue
        r = a[1:]
        c = bundle["values"].get("C" + r)
        m = isinstance(c, str) and re.match(r"(T[\w.-]+)\s", c)
        if not m or m.group(1) in info: continue
        mm = re.search(r"'(DB [^']+)'!\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+)", f)
        e = re.search(r"\(\$B\$(\d+)-\(?(-?[\d.]+)\)?\)/([\d.]+)", bundle["formulas"].get("E" + r, ""))
        if not mm or not e: continue
        sheet, c1, hr, c2 = mm.group(1), cn(mm.group(2)), int(mm.group(3)), cn(mm.group(4))
        hdr = bundle["db"][sheet][str(hr)][c1 - 1:c2]
        rows = []
        k = 0
        while str(hr + 1 + k) in bundle["db"][sheet] and k < 400:
            rows.append(bundle["db"][sheet][str(hr + 1 + k)][c1 - 1:c2]); k += 1
        info[m.group(1)] = {"hdr": hdr, "rows": rows, "r0": float(e.group(2)), "step": float(e.group(3))}
    return info


def identity_value(ti, name=""):
    """Column where the grid leaves the line unchanged (output = input): the BASELINE.
    Uses the median error (rows outside a grid's printed range are extrapolated)."""
    best, bj = None, None
    for j in range(len(ti["hdr"])):
        errs = sorted(abs(row[j] - (ti["r0"] + k * ti["step"])) for k, row in enumerate(ti["rows"]) if j < len(row) and isinstance(row[j], (int, float)))
        if len(errs) < 5: continue
        e = errs[len(errs) // 2]
        if best is None or e < best: best, bj = e, j
    if best is None or best > 2.0:
        raise SystemExit(f"{name}: no baseline column (best median error {best})")
    return ti["hdr"][bj]


def resolve_axis(name, ax, words, texts, base=None, fid=""):
    d = ax["dir"]; pos = "cy" if d == "Y" else "cx"
    if "pts" in ax:
        a, b, err = lsq(ax["pts"]); n = len(ax["pts"])
    elif "labels" in ax:
        x0, y0, x1, y1 = ax["box"]
        pts = []
        for txt, v in ax["labels"].items():
            hit = [t for t in texts if t["t"] == txt and x0 <= t["cx"] <= x1 and y0 <= t["cy"] <= y1]
            if not hit: raise SystemExit(f"{fid}/{name}: label '{txt}' not found in {ax['box']}")
            pts.append((v, hit[0][pos]))
        a, b, err = lsq(pts); n = len(pts)
    elif "row" in ax:
        lo, hi = ax["win"]
        perp = "cy" if d == "X" else "cx"
        ticks = [(w["v"], w[pos]) for w in words if abs(w[perp] - ax["row"]) < 4 and lo <= w[pos] <= hi and
                 (not ax.get("vals") or ax["vals"][0] <= w["v"] <= ax["vals"][1])]
        keep = []
        bl = [t for t in texts if t["t"] == "BASELINE" and lo - 3 <= t[pos] <= hi + 3]
        if base is not None and bl:
            keep = [(base, bl[0][pos])]
        pts = keep + ticks + [tuple(p) for p in ax.get("extra", [])]
        if len({p[0] for p in pts}) < 2: raise SystemExit(f"{fid}/{name}: not enough scale points {pts}")
        a, b, err, used = robust(pts, keep)
        n = len(used)
    else:
        lo, hi = ax["band"]; vlo, vhi = ax["vals"]
        perp = "cy" if d == "Y" else "cx"
        cand = [w for w in words if lo <= w[perp] <= hi and vlo <= w["v"] <= vhi]
        gs = [g for g in groups(cand, d) if len({w["v"] for w in g["w"]}) >= 3]
        if not gs: raise SystemExit(f"{fid}/{name}: no tick group found")
        g = (min if ax["pick"] in ("left", "upper") else max)(gs, key=lambda g: g["key"])
        a, b, err, used = robust([(w["v"], w[pos]) for w in g["w"]])
        n = len(used)
    if err > 2.0:
        raise SystemExit(f"{fid}/{name}: poor axis fit, max error {err:.2f} pt")
    return {"dir": d, "a": round(a, 4), "b": round(b, 6), "unit": ax.get("unit", ""), "n": n, "err": round(err, 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf1", required=True); ap.add_argument("--pdf2", required=True)
    ap.add_argument("--pylib"); ap.add_argument("--zoom", type=float, default=2.0); ap.add_argument("--colors", type=int, default=8)
    ap.add_argument("--only", help="comma-separated figure ids (for quick checks)")
    args = ap.parse_args()
    if args.pylib: sys.path.insert(0, args.pylib)
    import warnings; warnings.filterwarnings("ignore")
    import fitz
    from PIL import Image

    spec = json.load(open(os.path.join(ROOT, "tools", "chart_spec.json"), encoding="utf-8"))
    bundle = json.load(open(os.path.join(ROOT, "data", "workbook.json"), encoding="utf-8"))
    tinfo = table_info(bundle)
    docs = {"d1": fitz.open(args.pdf1), "d2": fitz.open(args.pdf2)}
    tables = {}
    for t, d in spec["tables"].items():
        d = dict(d)
        if d.get("kind") == "guide":
            if t not in tinfo: raise SystemExit(f"{t}: not found in the workbook")
            d["base"] = identity_value(tinfo[t], t)
        tables[t] = d
    only = set(args.only.split(",")) if args.only else None
    figs, total = {}, 0
    for fid, f in spec["figures"].items():
        if only and fid not in only: continue
        page = docs[f["pdf"]][f["page"] - 1]
        words, texts, lines = page_data(page)
        bases = {d["col"]: d["base"] for t, d in tables.items() if d["fig"] == fid and d.get("kind") == "guide"}
        axes = {n: resolve_axis(n, a, words, texts, bases.get(n), fid) for n, a in f["axes"].items()}
        panels = {n: panel_box(lines, p["band"], fid, (page.rect.width, page.rect.height)) for n, p in f["panels"].items()}
        W, H = page.rect.width, page.rect.height
        px0 = min(b[0] for b in panels.values()); px1 = max(b[2] for b in panels.values())
        py0 = min(b[1] for b in panels.values()); py1 = max(b[3] for b in panels.values())
        clip = fitz.Rect(max(18, px0 - 62), max(58, py0 - 175), min(W - 18, px1 + 70), min(H - 40, py1 + 42))
        pix = page.get_pixmap(matrix=fitz.Matrix(args.zoom, args.zoom), clip=clip, alpha=False)
        im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        # line art: 8 colours, lossless -> about a third of lossy WebP and sharper text
        im = im.quantize(args.colors, method=Image.Quantize.MEDIANCUT).convert("RGB")
        buf = io.BytesIO(); im.save(buf, "WEBP", lossless=True, quality=100, method=6)
        total += buf.tell()
        figs[fid] = {"title": f["title"], "box": [round(v, 2) for v in clip], "panels": panels, "axes": axes, "offset": f.get("offset", [0, 0]),
                     "entryUnit": f.get("entryUnit", ""), "exitUnit": f.get("exitUnit", ""),
                     "img": "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()}
        print(f"{fid:9s} {f['pdf']}:{f['page']:<3d} {len(buf.getvalue())//1024:4d} KB  " + "  ".join(f"{n}:{a['n']}/{a['err']}" for n, a in axes.items()))
    out = os.path.join(ROOT, "data", "charts.js")
    if only and os.path.exists(out):  # partial rebuild: keep the other figures
        old = json.loads(open(out, encoding="utf-8").read().split("=", 1)[1].rstrip().rstrip(";"))
        old["figures"].update(figs); figs = old["figures"]
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("window.TOLD_CHARTS=" + json.dumps({"figures": figs, "tables": tables}, separators=(",", ":"), ensure_ascii=False) + ";\n")
    print(f"wrote {out}: {len(figs)} figures, {len(tables)} tables, images {total/1e6:.2f} MB")


if __name__ == "__main__":
    main()
