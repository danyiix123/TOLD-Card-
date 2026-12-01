# C-130H TOLD Card

A take-off and landing data (TOLD) card app for the C-130H. Page 1 collects the inputs; page 2 fills in the TOLD card (front and back, laid out like the paper card) and lists go / no-go checks. It runs fully offline in a browser, on desktop or phone, and prints both sides of the card.

> **Planning aid only.** Not an approved technical order. Cross-check every value against the flight manual before operational use.

## How the numbers are computed

The app does not re-implement the performance charts. It evaluates, cell for cell, the formulas of the Calc sheet of `C-130H_TOLD_Database.xlsx`, a workbook that digitizes the charts of the performance manual. `engine.js` is a small Excel formula engine (IF, INDEX, MATCH, IFERROR, MIN/MAX, … with Excel's rules for blanks and comparisons).

Verified two ways:

- `test/engine.test.js`: every one of the 4,193 Calc formulas matches the values Excel cached in the workbook.
- `test/crosscheck.test.js`: the engine matches [pycel](https://github.com/dgorissen/pycel), an independent Excel evaluator, on 8 scenarios (`test/scenarios.json`).

Card conventions taken from the manual: minimum control speeds are rounded up; the gust increment (max 10 kt) is added to rotation, take-off, obstacle, approach, threshold and touchdown speeds; max-effort rotation = max-effort take-off speed − 5 kt.

## Chart data is not in this repository

The chart data comes from a manual whose distribution is restricted (export-controlled technical data). It is **git-ignored** and must be generated locally from the workbook you hold:

```
python tools/export_workbook.py "<path>/C-130H_TOLD_Database.xlsx" data/workbook.json
```

This writes `data/workbook.json` (used by the tests) and `data/workbook.js` (used by the app). Requires Python 3 with `openpyxl`.

The chart drawings ("how was this computed": the reading path drawn on the manual's figure) need the chart images and axis scales, also generated locally:

```
python tools/build_charts.py --pdf1 "<path>/Dash1 dash1-1-250.pdf" --pdf2 "<path>/Dash1 dash1-251-558.pdf"
```

It fits every axis from the tick labels printed on the page (and stops if a fit is off by more than 1.5 pt) and writes `data/charts.js`. Which figures are drawn is set in `tools/chart_spec.json`; values on other figures fall back to the list of calculation steps. Requires PyMuPDF and Pillow.

## Run

- **Development:** serve the folder (e.g. `python -m http.server 8131`) and open `http://localhost:8131/`.
- **Single offline file:** `python tools/build_single.py` writes `dist/C130-TOLD.html`, one file with everything inlined. Copy it to a phone and open it in a browser (Android Chrome works directly; on iPhone the Files preview does not run scripts).

## Hosted app (GitHub Pages, passphrase-locked)

The `docs/` folder is a small site: an unlock page plus `payload.bin`, the whole offline app encrypted with AES-256-GCM (key from the passphrase via PBKDF2-SHA256, 600,000 iterations). Only ciphertext is published; the chart data is never in the repo in readable form, and the passphrase is never stored anywhere in the repo.

- Open the site once online and enter the passphrase. The derived key (not the passphrase) stays on that device, so later opens skip the prompt.
- **Install it:** iPhone Safari → Share → *Add to Home Screen*; Android Chrome → menu → *Install app*.
- **Offline:** a service worker keeps the last version. When online it always fetches the newest build.

Build or update it:

```
python tools/export_workbook.py "<path>/C-130H_TOLD_Database.xlsx" data/workbook.json
python tools/build_single.py
node tools/build_pages.mjs          # asks for the passphrase (hidden); or set TOLD_PASSPHRASE
```

Then commit and push `docs/`. Updates keep the same salt, so phones that are already unlocked keep working. To change the passphrase use `node tools/build_pages.mjs --new-salt`; everyone then has to enter the new one. GitHub setup (once): *Settings → Pages → Deploy from a branch → `main` / `/docs`*.

Icons: `python tools/make_icons.py` (writes `pages/icon-*.png`).

Inputs and the fleet configuration (Rosemount, EPCS, H+ pack, 60/90 KVA per tail) are kept in the browser's local storage.

## Tests

```
node test/engine.test.js test/before-fix.json   # needs an export made with --with-cache from a workbook saved by Excel
node test/crosscheck.test.js                     # needs data/ and test/pycel_out.json
python test/pycel_reference.py <workbook.xlsx> test/scenarios.json test/pycel_out.json   # needs pycel
```

## Files

| File | Purpose |
|---|---|
| `index.html`, `app.js`, `styles.css` | Inputs page and TOLD card |
| `engine.js` | Excel formula engine (browser + Node) |
| `tools/export_workbook.py` | Workbook → `data/` bundle |
| `tools/build_single.py` | Bundle into one offline HTML file |
| `test/` | Engine regression and cross-check tests |
