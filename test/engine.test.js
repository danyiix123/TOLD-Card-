// Regression test: evaluate every Calc formula with the engine and compare it with the
// value Excel cached in the workbook (same inputs). Also checks that every MATCH lookup
// row is ascending (the engine's approximate MATCH relies on it, as Excel does).
//   node test/engine.test.js test/before-fix.json
const fs = require("fs");
const path = require("path");
const { createEngine } = require("../engine.js");

const file = process.argv[2] || path.join(__dirname, "before-fix.json");
if (!fs.existsSync(file)) {
  console.log(`skipped: ${file} not found. Create it with:\n  python tools/export_workbook.py <workbook.xlsx saved by Excel> test/before-fix.json --with-cache`);
  process.exit(0);
}
const bundle = JSON.parse(fs.readFileSync(file, "utf8"));
const eng = createEngine(bundle);

const inputs = {};
for (const it of bundle.inputs) if (it.value !== null && it.label) inputs["C" + it.row] = it.value;
eng.run(inputs);

let n = 0, bad = 0, maxRel = 0;
for (const [addr, cached] of Object.entries(bundle.cache)) {
  let v = eng.get(addr);
  if (eng.isErr(v)) v = String(v);
  n++;
  const a = cached === null ? "" : cached;
  let ok;
  if (typeof a === "number" && typeof v === "number") {
    const rel = Math.abs(a - v) / Math.max(1, Math.abs(a));
    maxRel = Math.max(maxRel, rel);
    ok = rel < 1e-6;
  } else ok = a === v || (a === "" && v === null);
  if (!ok) { bad++; if (bad <= 25) console.log("MISMATCH", addr, "excel=", JSON.stringify(a), "engine=", JSON.stringify(v), bundle.formulas[addr].slice(0, 120)); }
}
console.log(`cells ${n}, mismatches ${bad}, max relative diff ${maxRel.toExponential(2)}`);

// MATCH lookup rows must be ascending
const re = /MATCH\([^,]+,'([^']+)'!\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+),1\)/g;
const seen = new Set(); let notAsc = 0;
const colNum = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
for (const f of Object.values(bundle.formulas)) {
  for (const m of f.matchAll(re)) {
    const key = m.slice(1).join("|"); if (seen.has(key)) continue; seen.add(key);
    const row = bundle.db[m[1]][m[3]]; const vals = row.slice(colNum(m[2]) - 1, colNum(m[4])).filter((x) => typeof x === "number");
    for (let i = 1; i < vals.length; i++) if (vals[i] < vals[i - 1]) { notAsc++; console.log("NOT ASCENDING", key); break; }
  }
}
console.log(`MATCH lookup rows checked ${seen.size}, not ascending ${notAsc}`);
process.exit(bad || notAsc ? 1 : 0);
