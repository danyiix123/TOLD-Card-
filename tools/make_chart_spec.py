"""Generate tools/chart_spec.json: where every workbook chart table lives on the manual page.

Positions come from tools/survey_pages.py (tick labels, BASELINE markers, label words) and
are checked by tools/build_charts.py, which fits every axis and stops on a poor fit.

Vocabulary
  family : enter on one axis, cross a family of curves, leave on the other axis
           in/out = {"dir": "x"|"y", "axis": name | "page"}   ("page" = workbook already in page units)
  guide  : correction grid; follow the guide lines from the baseline to the condition's value.
           flow "h": the line moves horizontally (in/out are y); grid scale runs along x
           flow "v": the line moves vertically   (in/out are x); grid scale runs along y
Axis definitions (resolved by build_charts.py)
  A(dir, pick, band, vals)             tick-label group (dir X: horizontal axis, Y: vertical)
  P(dir, [[value, coord], ...])        explicit points
  T(dir, row, win, vals)               grid scale: tick words in the row at `row`, inside `win`
                                       along the axis, plus the BASELINE marker in `win`
  L(dir, {text: value}, box)           label words (two-state grids: YES/NO, ON/OFF, ...)
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TITLES = {
    "3-6": "Take-Off Engine Settings", "3-8": "Take-Off Factor, Normal Bleed",
    "3-12": "Maximum Recommended Crosswind for Take-Off",
    "3-13A": "Refusal Speed and Critical Engine Failure Speed",
    "3-13B": "Refusal Speed and Critical Engine Failure Speed (Rosemount)",
    "3-14": "Rotation Speed, Three and Four Engines, 50 Percent Flaps",
    "3-15": "Take-Off Speed, Three and Four Engines, 50 Percent Flaps",
    "3-16": "Obstacle Clearance Speed, Three and Four Engines, 50 Percent Flaps",
    "3-17": "Take-Off and Obstacle Clearance Speeds, Maximum Effort, Four Engines, 50 Percent Flaps",
    "3-18": "Ground Minimum Control Speed with One Engine Inoperative, 50 Percent Flaps",
    "3-19": "Air Minimum Control Speed in Ground Effect, Gear Down, 50 Percent Flaps",
    "3-20": "Air Minimum Control Speed Out of Ground Effect, Gear Down, 50 Percent Flaps",
    "3-33": "Critical Field Length – Balanced Field Length",
    "3-34": "Critical Field Length – Unbalanced Field Length",
    "3-35": "Minimum Field Length for Maximum Effort Take-Off, 50 Percent Flaps",
    "3-36": "Minimum Field Length for Three Engine Take-Off, 50 Percent Flaps",
    "3-37": "Take-Off Distance on Four Engines",
    "3-38": "Maximum Effort Take-Off Distance on Four Engines, 50 Percent Flaps",
    "3-39": "Take-Off Distance on Three Engines, 50 Percent Flaps",
    "3-40A": "Acceleration Check Time, Four Engines, 50 Percent Flaps",
    "3-40B": "Acceleration Check Time, Four Engines, 50 Percent Flaps (Rosemount)",
    "3-44": "Climb-Out Factor, Four Engines", "3-51": "Climb-Out Factor, Three Engines",
    "3-55": "Climb Gradient Four Engine", "3-56": "Climb Gradient Four Engine Maximum Effort",
    "3-58": "Climb Gradient Three Engine",
    "4-7A": "Climb Speed, 4 Engines", "4-7B": "Climb Speed, 4 Engines (Rosemount)",
    "4-15A": "Climb Speed, 3 Engines", "4-15B": "Climb Speed, 3 Engines (Rosemount)",
    "5-144": "Service Ceiling on 3 or 2 Engines, Normal Bleed, Asymmetric Power",
    "9-2": "Maximum Recommended Crosswind for Landing",
    "9-3": "Threshold Speed, Flight Idle", "9-4": "Touchdown Speed, Flight Idle",
    "9-5": "Landing Distance Over 50 Foot Obstacle", "9-6": "Landing Ground Roll",
}
# figures that have more than one sheet (caption says "Sheet n")
MULTI = {"3-6", "3-8", "3-13A", "3-13B", "3-14", "3-15", "3-16", "3-17", "3-18", "3-19", "3-20", "3-33", "3-34",
         "3-35", "3-36", "3-37", "3-38", "3-39", "3-40A", "3-40B", "3-55", "3-56", "3-58", "4-7A", "4-7B", "9-3", "9-4", "9-5", "9-6"}


def A(dir, pick, band, vals, unit=""): return {"dir": dir, "pick": pick, "band": band, "vals": vals, "unit": unit}
def P(dir, pts, unit=""): return {"dir": dir, "pts": pts, "unit": unit}
def T(dir, row, win, unit="", vals=None, extra=None):
    d = {"dir": dir, "row": row, "win": win, "unit": unit, "baseline": True}
    if vals: d["vals"] = vals
    if extra: d["extra"] = extra
    return d
def L(dir, labels, box, unit=""): return {"dir": dir, "labels": labels, "box": box, "unit": unit}


FIG, TAB = {}, {}


# workbook ids that name the page instead of the sheet: page -> sheet number
PSHEET = {"3-35p165": 2, "3-35p166": 3, "3-36p168": 2, "3-37p170": 2, "3-37p171": 3, "3-37p172": 4,
          "3-38p175": 2, "3-38p176": 3, "3-38p177": 4, "3-39p179": 2, "3-39p180": 3}


def fig(fid, pdf, page, axes, band=(170, 700), offset=None, entry=None, exit=None, panels=None):
    if fid in PSHEET:
        num, sheet = fid.split("p")[0], str(PSHEET[fid])
    else:
        num, _, sheet = fid.partition("s")
    title = f"Figure {num}" + (f" (Sheet {sheet})" if num in MULTI and sheet else "") + " · " + TITLES[num]
    f = {"pdf": pdf, "page": page, "title": title, "panels": panels or {"main": {"band": list(band)}}, "axes": axes}
    if offset: f["offset"] = offset
    if entry: f["entryUnit"] = entry
    if exit: f["exitUnit"] = exit
    FIG[fid] = f


def fam(t, fid, ind, inax, outd, outax, enter=None, exit=None, param=None, paramMap=None, panel="main"):
    d = {"fig": fid, "panel": panel, "kind": "family", "in": {"dir": ind, "axis": inax}, "out": {"dir": outd, "axis": outax}}
    if enter: d["enter"] = enter
    if exit: d["exit"] = exit
    if param: d["param"] = param
    if paramMap: d["paramMap"] = paramMap
    TAB[t] = d


def guide(t, fid, flow, col, param, enter=None, exit=None, panel="main"):
    d = {"fig": fid, "panel": panel, "kind": "guide", "flow": flow, "col": col}
    d["paramMap" if isinstance(param, dict) else "param"] = param
    if enter: d["enter"] = enter
    if exit: d["exit"] = exit
    TAB[t] = d


KFT = "×1000 ft"
HP = {"0": "H+ pack off", "1": "H+ pack on"}
ASK = {"0": "anti-skid on", "1": "anti-skid off"}
GEN = {"0": "40/60 KVA generators", "1": "60/90 KVA generators"}
REV = {"0": "4 reverse", "1": "2 rev / 2 ground idle", "2": "4 ground idle"}
GWP = "{v} ×1000 lb"

# ---------------- Fig 3-6 take-off torque (vertical flow upward) ----------------
for fid, page, tit, hp, tq in (("3-6s1", 88, [530, 680], (60, 490, 90, 530), "torque"), ("3-6s3", 90, [530, 680], (60, 490, 90, 530), "torque")):
    fig(fid, "d1", page, {"tit": A("Y", "left", tit, [800, 1100], "°C TIT"), "hpack": L("Y", {"OFF": 0, "ON": 1}, hp),
                          "torque": A("Y", "right", [180, 690], [6, 20], "×1000 in-lb")}, band=(180, 700), entry="°C OAT")
    s = fid
    guide(f"T{s}_TIT", fid, "v", "tit", "TIT {v} °C", enter="bottom")
    guide(f"T{s}_HPACK", fid, "v", "hpack", HP)
    fam(f"T{s}_PA", fid, "x", "page", "y", "torque", exit="right", param="PA {v1000} ft")
fig("3-6s2", "d1", 89, {"oat": P("X", [[-100, 104], [-80, 140], [-60, 176], [-40, 212], [0, 285]], "°C"),
                        "tit": A("Y", "right", [170, 380], [1000, 1100], "°C TIT")}, band=(170, 700))
fam("T3-6s2_TITLIM", "3-6s2", "x", "oat", "y", "tit", enter="bottom", exit="right", param="PA {v1000} ft")
fig("3-6s4", "d1", 91, {"oat": P("X", [[-100, 101], [-80, 137], [-60, 173], [-40, 209], [0, 281]], "°C"),
                        "tit": A("Y", "right", [170, 380], [1000, 1100], "°C TIT")}, band=(170, 700))
fam("T3-6s4_TITLIM", "3-6s4", "x", "oat", "y", "tit", enter="bottom", exit="right", param="PA {v1000} ft")

# ---------------- Fig 3-8 take-off factor (enter left, then down through the grids) ----------------
for fid, page, oat, tit, eng, hp, gen in (
        ("3-8s1", 93, ([180, 405], [-100, 40]), [405, 510], [[100, 520.0], [95, 550.6]], (100, 570, 130, 620), [[0, 641.8], [1, 671.9]]),
        ("3-8s2", 94, ([180, 372], [-20, 80]), [372, 490], [[100, 498.0], [95, 532.6]], (65, 560, 95, 610), [[0, 637.2], [1, 673.0]])):
    fig(fid, "d1", page, {"oat": A("Y", "left", oat[0], oat[1], "°C"), "tit": A("Y", "left", tit, [800, 1100], "°C TIT"),
                          "eng": P("Y", eng, "% engines"), "hpack": L("Y", {"OFF": 0, "ON": 1}, hp), "gen": P("Y", gen)},
        band=(175, 690), exit="TOF")
    fam(f"T{fid}_PA", fid, "y", "oat", "x", "page", enter="left", param="PA {v1000} ft")
    guide(f"T{fid}_TIT", fid, "v", "tit", "TIT {v} °C")
    guide(f"T{fid}_ENG", fid, "v", "eng", "{v} % engines")
    guide(f"T{fid}_HPACK", fid, "v", "hpack", HP)
    guide(f"T{fid}_GEN", fid, "v", "gen", GEN, exit="bottom")

# ---------------- crosswind ----------------
fig("3-12", "d1", 100, {"gw": A("X", "lower", [30, 590], [80, 180], "×1000 lb"), "xw": A("Y", "left", [180, 670], [0, 40], "kt")})
fam("T3-12", "3-12", "x", "gw", "y", "xw", enter="bottom", exit="left", param="RCR {v}")
fig("9-2", "d2", 284, {"gw": A("X", "lower", [30, 590], [80, 180], "×1000 lb"), "xw": A("Y", "left", [180, 670], [0, 40], "kt")})
fam("T9-2", "9-2", "x", "gw", "y", "xw", enter="bottom", exit="left", param="RCR {v}")

# ---------------- Fig 3-13A / 3-13B refusal speed ----------------
R = {"A": dict(s1=(101, [170, 660]), s2=(102,), s3=(103, 658.7, [[110, 180], [190, 265], [275, 395], [410, 535]]),
               s4=(104, 653.4, [[80, 245], [262, 392]], (400, 640, 500, 665)), s5=(105,), s6=(106,), s7=(107,)),
     "B": dict(s1=(108, [170, 660]), s2=(109,), s3=(110, 658.1, [[78, 148], [158, 230], [240, 362], [375, 500]]),
               s4=(111, 653.4, [[115, 280], [297, 427]], (440, 640, 540, 665)), s5=(112,), s6=(113,), s7=(114,))}
for v, d in R.items():
    f = f"3-13{v}"
    fig(f + "s1", "d1", d["s1"][0], {"tof": A("Y", "left", d["s1"][1], [-2, 10], "TOF"), "rf": A("X", "lower", [30, 590], [0, 14], "refusal factor")})
    fam(f"T{f}s1_RWY", f + "s1", "y", "tof", "x", "rf", enter="left", exit="bottom", param="{v}k ft runway")
    fig(f + "s2", "d1", d["s2"][0], {"rf": A("X", "lower", [30, 590], [0, 14], "refusal factor"), "kias": A("Y", "right", [170, 470], [100, 180], "KIAS")})
    fam(f"T{f}s2_GW", f + "s2", "x", "rf", "y", "kias", enter="bottom", exit="right", param=GWP)
    p, row, w = d["s3"]
    fig(f + "s3", "d1", p, {"flaps": T("X", row, w[0], "% flaps"), "brake": T("X", row, w[1], "psi"), "drag": T("X", row, w[2]), "rsc": T("X", row, w[3])},
        entry="KIAS", exit="KIAS")
    guide(f"T{f}s3_flaps", f + "s3", "h", "flaps", "flaps {v} %", enter="left")
    guide(f"T{f}s3_brake", f + "s3", "h", "brake", "brakes {v} psi")
    guide(f"T{f}s3_drag", f + "s3", "h", "drag", "drag {v}")
    guide(f"T{f}s3_rsc", f + "s3", "h", "rsc", "RSC {v}", exit="right")
    p, row, w, box = d["s4"]
    fig(f + "s4", "d1", p, {"wind": T("X", row, w[0], "kt"), "rcr": T("X", row, w[1]), "antiskid": L("X", {"YES": 0, "NO": 1}, box)},
        entry="KIAS", exit="KIAS")
    guide(f"T{f}s4_wind", f + "s4", "h", "wind", "wind {v} kt", enter="left")
    guide(f"T{f}s4_rcr", f + "s4", "h", "rcr", "RCR {v}")
    guide(f"T{f}s4_antiskid", f + "s4", "h", "antiskid", ASK, exit="right")
    for s, rcr in (("s5", "RCR12"), ("s6", "RCR5"), ("s7", "RCR2")):
        fig(f + s, "d1", d[s][0], {"k0": A("X", "lower", [30, 590], [40, 180], "KIAS"), "k": A("Y", "left", [170, 670], [40, 180], "KIAS")})
        fam(f"T{f}{s}_SLOPE_{rcr}", f + s, "x", "k0", "y", "k", enter="bottom", exit="left", param="slope {v} %")

# ---------------- distance charts, sheet 1 (take-off factor -> gross weight -> distance) ----------------
for fid, page in (("3-33s1", 153), ("3-35s1", 164), ("3-36s1", 167), ("3-37s1", 169), ("3-38s1", 174), ("3-39s1", 178)):
    # these tables output the distance itself (x1000 ft), read on the right-hand scale
    fig(fid, "d1", page, {"tof": A("X", "lower", [30, 590], [-2, 8], "TOF"), "d": A("Y", "right", [170, 680], [0, 9], KFT)})
    fam(f"T{fid}_GW", fid, "x", "tof", "y", "d", enter="bottom", exit="right", param=GWP)


def gpage(fid, page, row, grids, enter_first=True, pdf="d1", extra_axes=None, exit=KFT, entry=KFT):
    """Correction-grid page: grids = [(table suffix, axis-def, param)], horizontal flow left -> right."""
    axes = {name: ax for name, ax, _ in grids}
    if extra_axes: axes.update(extra_axes)
    fig(fid, pdf, page, axes, entry=entry, exit=exit)
    for i, (name, ax, param) in enumerate(grids):
        guide(f"T{fid}_{name}", fid, "h", name, param, enter="left" if i == 0 else None, exit="right" if i == len(grids) - 1 else None)


W = lambda row, win, unit="": T("X", row, win, unit)
gpage("3-33s2", 154, 652.7, [("drag", W(652.7, [70, 215]), "drag {v}"), ("rcr", W(652.7, [230, 345]), "RCR {v}"), ("slope", W(652.7, [355, 500], "%"), "slope {v} %")])
gpage("3-33s3", 155, 651.6, [("wind", W(651.6, [105, 290], "kt"), "wind {v} kt"), ("flaps", W(651.6, [315, 415], "%"), "flaps {v} %"), ("brake", W(651.6, [430, 545], "psi"), "brakes {v} psi")])
gpage("3-33s4", 156, 651.4, [("antiskid", L("X", {"YES": 0, "NO": 1}, (70, 640, 190, 660)), ASK), ("rsc", W(651.4, [200, 345]), "RSC {v}"), ("dvto", W(651.4, [360, 505], "kt"), "+{v} kt take-off speed")])
# Fig 3-34 unbalanced
fig("3-34s1", "d1", 157, {"tof": A("X", "lower", [30, 590], [-2, 6], "TOF"), "un": A("Y", "right", [170, 670], [10, 90], "unbalanced number")})
fam("T3-34s1_TDEV", "3-34s1", "x", "tof", "y", "un", enter="bottom", exit="right", param="{v} °C dev")
fig("3-34s3", "d1", 159, {"tof": A("X", "lower", [30, 590], [-2, 7], "TOF"), "un": A("Y", "right", [170, 670], [20, 60], "unbalanced number")})
fam("T3-34s3_TDEV", "3-34s3", "x", "tof", "y", "un", enter="bottom", exit="right", param="{v} °C dev")
fig("3-34s2", "d1", 158, {"un": A("X", "lower", [30, 590], [10, 90], "unbalanced number"), "d": A("Y", "right", [170, 680], [2, 8], KFT)})
fam("T3-34s2_GW", "3-34s2", "x", "un", "y", "d", enter="bottom", exit="right", param=GWP)
fig("3-34s4", "d1", 160, {"un": A("X", "lower", [30, 590], [20, 60], "unbalanced number"), "d": A("Y", "right", [170, 680], [2, 5], KFT)})
fam("T3-34s4_GW", "3-34s4", "x", "un", "y", "d", enter="bottom", exit="right", param=GWP)
gpage("3-34s5", 161, 643.6, [("dvto", W(643.6, [110, 240], "kt"), "+{v} kt take-off speed"), ("drag", W(643.6, [250, 375]), "drag {v}"), ("flaps", W(643.6, [390, 460], "%"), "flaps {v} %"), ("brake", W(643.6, [470, 550], "psi"), "brakes {v} psi")])
gpage("3-34s6", 162, 649.2, [("slope", W(649.2, [65, 270], "%"), "slope {v} %"), ("wind", W(649.2, [300, 505], "kt"), "wind {v} kt")])
gpage("3-34s7", 163, 642.4, [("antiskid", L("X", {"ON": 0, "OFF": 1}, (105, 635, 190, 650)), ASK), ("rcr", W(642.4, [200, 395]), "RCR {v}"), ("rsc", W(642.4, [405, 545]), "RSC {v}")])
# Fig 3-35 / 3-36 minimum field length
gpage("3-35p165", 165, 653.5, [("slope", W(653.5, [120, 250], "%"), "slope {v} %"), ("wind", W(653.5, [262, 392], "kt"), "wind {v} kt"), ("dvto", W(653.5, [405, 535], "kt"), "+{v} kt take-off speed")])
gpage("3-35p166", 166, 650.7, [("brake", W(650.7, [75, 150], "psi"), "brakes {v} psi"), ("rsc", W(650.7, [162, 235]), "RSC {v}"), ("rcr", W(650.7, [250, 352]), "RCR {v}"), ("drag", W(650.7, [368, 500]), "drag {v}")])
gpage("3-36p168", 168, 636.6, [("slope", W(636.6, [70, 145], "%"), "slope {v} %"), ("wind", W(636.6, [155, 285], "kt"), "wind {v} kt"), ("drag", W(636.6, [298, 425]), "drag {v}"), ("dvto", W(636.6, [440, 505], "kt"), "+{v} kt take-off speed")])
# Fig 3-37 take-off distance
gpage("3-37p170", 170, 652.9, [("slope", W(652.9, [75, 255], "%"), "slope {v} %"), ("rsc", W(652.9, [280, 380]), "RSC {v}"), ("dvto", W(652.9, [400, 500], "kt"), "+{v} kt take-off speed")])
gpage("3-37p171", 171, 660.2, [("flaps", W(660.2, [115, 175], "%"), "flaps {v} %"), ("wind", W(660.2, [185, 420], "kt"), "wind {v} kt"), ("drag", W(660.2, [430, 535]), "drag {v}")])
gpage("3-37p172", 172, 658.6, [("height", W(658.6, [80, 140], "ft"), "{v} ft above lift-off"), ("wind", W(658.6, [150, 385], "kt"), "wind {v} kt"), ("drag", W(658.6, [395, 495]), "drag {v}")])
# Fig 3-38 max effort distance
gpage("3-38p175", 175, 645.5, [("slope", W(645.5, [105, 255], "%"), "slope {v} %"), ("wind", W(645.5, [275, 425], "kt"), "wind {v} kt"), ("dvto", W(645.5, [445, 525], "kt"), "+{v} kt take-off speed")])
gpage("3-38p176", 176, 658.0, [("rsc", W(658.0, [80, 215]), "RSC {v}"), ("drag", W(658.0, [265, 495]), "drag {v}")])
gpage("3-38p177", 177, 660.1, [("height", W(660.1, [105, 190], "ft"), "{v} ft above lift-off"), ("wind", W(660.1, [210, 362], "kt"), "wind {v} kt"), ("drag", W(660.1, [385, 535]), "drag {v}")])
# Fig 3-39 three-engine distance
gpage("3-39p179", 179, 649.0, [("slope", W(649.0, [110, 222], "%"), "slope {v} %"), ("dvto", W(649.0, [232, 295], "kt"), "+{v} kt take-off speed"), ("wind", W(649.0, [302, 412], "kt"), "wind {v} kt"), ("drag", W(649.0, [422, 532]), "drag {v}")])
gpage("3-39p180", 180, 658.2, [("height", W(658.2, [72, 185], "ft"), "{v} ft above lift-off"), ("wind", W(658.2, [190, 400], "kt"), "wind {v} kt"), ("drag", W(658.2, [408, 500]), "drag {v}")])

# ---------------- Fig 3-40 acceleration check time ----------------
for v, s1, s2, smoe in (("A", 181, 182, [[0.9, 300], [1.0, 321.5], [1.1, 343], [1.2, 364], [1.3, 385]]),
                        ("B", 183, 184, [[0.9, 300], [1.0, 321], [1.1, 342.5], [1.2, 363], [1.3, 384]])):
    f = f"3-40{v}"
    fig(f + "s1", "d1", s1, {"tof": A("Y", "left", [180, 515], [-2, 8], "TOF"), "time": A("Y", "right", [180, 640], [100, 150], "s")})
    fam(f"T{f}s1_GW", f + "s1", "y", "tof", "x", "page", enter="left", param=GWP)
    fam(f"T{f}s1_KIAS", f + "s1", "x", "page", "y", "time", exit="right", param="{v} KIAS check speed")
    row = 664.7 if v == "A" else 663.0
    gpage(f + "s2", s2, row, [("wind", W(row, [80, 182], "kt"), "wind {v} kt"), ("slope", W(row, [188, 287], "%"), "slope {v} %"),
                              ("smoe", P("X", smoe), "SMOE {v}"), ("drag", W(row, [398, 500]), "drag {v}")], entry="s", exit="s")

# ---------------- climb-out factor ----------------
fig("3-44", "d1", 193, {"tof": A("Y", "left", [180, 660], [-2, 8], "TOF"), "cof": A("X", "lower", [30, 590], [40, 220], "COF")})
fam("T3-44_GW", "3-44", "y", "tof", "x", "cof", enter="left", exit="bottom", param=GWP)
fig("3-51", "d1", 206, {"tof": A("Y", "left", [170, 650], [-1, 6], "TOF"), "cof": A("X", "lower", [30, 590], [60, 220], "COF")})
fam("T3-51_GW", "3-51", "y", "tof", "x", "cof", enter="left", exit="bottom", param=GWP)

# ---------------- climb gradient ----------------
def grad(fid, page, xrow_band, ylabel_band, t, param, xvals=(0, 1000), xunit="ft/NM", pdf="d1", axes=None, offset=None):
    fig(fid, pdf, page, axes or {"x": A("X", "lower", [30, 590], list(xvals), xunit), "y": A("Y", "left", ylabel_band, [0, 1000], "ft/NM")}, offset=offset)
    fam(t, fid, "x", "x", "y", "y", enter="bottom", exit="left", param=param)


grad("3-55s1", 213, [600, 650], [220, 630], "T3-55s1_COF", "COF {v}", (0, 8000), "ft")
grad("3-55s2", 214, [600, 650], [220, 630], "T3-55s2", "drag {v}")
grad("3-55s3", 215, [620, 670], [220, 650], "T3-55s3", "wind {v} kt")
grad("3-56s1", 216, [600, 650], [210, 630], "T3-56s1_COF", "COF {v}", (0, 8000), "ft")
grad("3-56s2", 217, [590, 640], [210, 615], "T3-56s2", "drag {v}")
grad("3-56s3", 218, [600, 650], [210, 635], "T3-56s3", "wind {v} kt")
grad("3-58s1", 222, None, None, "T3-58s1_COF", "COF {v}",
     axes={"x": P("X", [[0, 93.84], [500, 178.61], [1000, 263.37], [1500, 348.12], [2000, 432.88], [2500, 517.63]], "ft"),
           "y": P("Y", [[0, 628.17], [500, 445.15], [1000, 262.14]], "ft/NM")}, offset=[90, 216])
grad("3-58s2", 223, [600, 660], [250, 640], "T3-58s2_COF", "COF {v}", (0, 8000), "ft")
grad("3-58s3", 224, [600, 650], [230, 640], "T3-58s3", "drag {v}")
grad("3-58s4", 225, [620, 670], [230, 645], "T3-58s4", "wind {v} kt")

# ---------------- climb speed ----------------
for f, page, pdf in (("4-7As1", 239, "d1"), ("4-7Bs1", 241, "d1")):
    fig(f, pdf, page, {"pa": A("X", "lower", [30, 590], [-5, 45], "×1000 ft PA"), "kias": A("Y", "right", [170, 650], [110, 200], "KIAS")})
    fam(f"T{f}_GW", f, "x", "pa", "y", "kias", enter="bottom", exit="right", param=GWP)
for f, page, row, w in (("4-7As2", 240, 634.0, [[95, 215], [225, 285], [315, 372], [405, 485]]), ("4-7Bs2", 242, 634.8, [[99, 220], [230, 290], [320, 376], [410, 490]])):
    gpage(f, page, row, [("tdev", W(row, w[0], "°C"), "{v} °C dev"), ("tit", W(row, w[1], "°C"), "TIT {v} °C"),
                         ("eng", W(row, w[2], "%"), "{v} % engines"), ("drag", W(row, w[3]), "drag {v}")], entry="KIAS", exit="KIAS")
for f, page in (("4-15A", 3), ("4-15B", 5)):
    fig(f + "s1", "d2", page, {"pa": A("X", "lower", [30, 590], [-5, 40], "×1000 ft PA"), "kias": A("Y", "right", [170, 650], [110, 190], "KIAS")})
    fam(f"T{f}s1_GW", f + "s1", "x", "pa", "y", "kias", enter="bottom", exit="right", param=GWP)
FIG["4-15As1"]["title"] = "Figure 4-15A · " + TITLES["4-15A"]
FIG["4-15Bs1"]["title"] = "Figure 4-15B · " + TITLES["4-15B"]

# ---------------- Fig 5-144 service ceiling (vertical flow upward, then left) ----------------
fig("5-144", "d2", 179, {"tdev": P("Y", [[50, 552.26], [0, 588.15], [-50, 624.08], [-100, 659.63]], "°C dev"),
                         "drag": P("Y", [[50, 462.99], [25, 480.79], [0, 498.56], [-25, 516.68]]),
                         "pa": P("Y", [[35, 194.54], [0, 444.86]], "×1000 ft")}, offset=[90, 216], entry="×1000 lb", band=(180, 680))
guide("T5-144_TDEV", "5-144", "v", "tdev", "{v} °C dev", enter="bottom")
guide("T5-144_DRAG", "5-144", "v", "drag", "drag {v}")
fam("T5-144_3ENG", "5-144", "x", "page", "y", "pa", exit="left", param="3 engines, {v} %")
fam("T5-144_2ENG", "5-144", "x", "page", "y", "pa", exit="left", param="2 engines, {v} %")

# ---------------- landing ----------------
FLAPS = {"0": "0 % flaps", "50": "50 % flaps", "100": "100 % flaps", "101": "100 % (max effort)"}
for f, pdf, page in (("9-3s1", "d2", 285), ("9-3s2", "d2", 286), ("9-4s1", "d2", 287), ("9-4s2", "d2", 288)):
    fig(f, pdf, page, {"gw": A("X", "lower", [30, 590], [80, 180], "×1000 lb"), "kias": A("Y", "left", [170, 660], [80, 180], "KIAS")})
    fam(f"T{f}", f, "x", "gw", "y", "kias", enter="bottom", exit="left", paramMap=FLAPS)
fig("9-5s1", "d2", 289, {"gw": A("X", "lower", [30, 590], [80, 180], "×1000 lb"), "d": A("Y", "right", [170, 670], [2, 9], KFT)})
fam("T9-5s1_PA", "9-5s1", "x", "gw", "y", "d", enter="bottom", exit="right", param="PA {v1000} ft")
fig("9-6s1", "d2", 292, {"gw": A("X", "lower", [30, 590], [80, 180], "×1000 lb"), "d": A("Y", "right", [170, 670], [1, 5], KFT)})
fam("T9-6s1_PA", "9-6s1", "x", "gw", "y", "d", enter="bottom", exit="right", param="PA {v1000} ft")
gpage("9-5s2", 290, 629.6, [("tdev", W(629.6, [78, 212], "°C"), "{v} °C dev"), ("drag", W(629.6, [222, 332]), "drag {v}"),
                            ("brake", P("X", [[2030, 350.7], [3000, 374.7]], "psi"), "brakes {v} psi"),
                            ("antiskid", L("X", {"YES": 0, "NO": 1}, (390, 625, 432, 640)), ASK),
                            ("dvtd", W(629.6, [440, 500], "kt"), "+{v} kt touchdown speed")], pdf="d2")
gpage("9-5s3", 291, 648.9, [("engines", P("X", [[0, 128.2], [1, 147.5], [2, 168.4]]), REV), ("rcr", W(648.9, [180, 258]), "RCR {v}"),
                            ("slope", W(648.9, [266, 362], "%"), "slope {v} %"), ("wind", W(648.9, [370, 468], "kt"), "wind {v} kt"),
                            ("flaps", W(648.9, [474, 530], "%"), "flaps {v} %")], pdf="d2")
gpage("9-6s2", 293, 624.8, [("tdev", W(624.8, [105, 242], "°C"), "{v} °C dev"), ("drag", W(624.8, [252, 366]), "drag {v}"),
                            ("brake", P("X", [[2030, 385.4], [3000, 410.2]], "psi"), "brakes {v} psi"),
                            ("antiskid", L("X", {"YES": 0, "NO": 1}, (425, 620, 470, 635)), ASK),
                            ("dvtd", W(624.8, [478, 540], "kt"), "+{v} kt touchdown speed")], pdf="d2")
gpage("9-6s3", 294, 649.5, [("engines", P("X", [[0, 83.3], [1, 104.4], [2, 125.9]]), REV), ("rcr", W(649.5, [140, 220]), "RCR {v}"),
                            ("slope", W(649.5, [228, 328], "%"), "slope {v} %"), ("wind", W(649.5, [336, 436], "kt"), "wind {v} kt"),
                            ("flaps", W(649.5, [442, 502], "%"), "flaps {v} %")], pdf="d2")


def main():
    path = os.path.join(ROOT, "tools", "chart_spec.json")
    spec = json.load(open(path, encoding="utf-8"))
    # keep the hand-checked speed charts; convert them to the generic layout
    for fid, f in spec["figures"].items():
        if fid not in FIG:
            num, _, sheet = fid.partition("s")
            f["title"] = f"Figure {num}" + (f" (Sheet {sheet})" if sheet else "") + " · " + TITLES[num]
            FIG[fid] = f
    for t, v in spec.get("tables", {}).items():
        if isinstance(v, list):  # original pilot format: [figure, template name]
            fid, tpl = v
            TAB.setdefault(t, dict(spec["templates"][tpl], fig=fid, kind="family"))
        else:
            TAB.setdefault(t, v)
    out = {"_doc": spec.get("_doc", ""), "figures": FIG, "tables": TAB}
    json.dump(out, open(path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"{len(FIG)} figures, {len(TAB)} tables -> {path}")


if __name__ == "__main__":
    main()
