// Cross-check: the app engine vs pycel (independent Excel evaluator) on the scenarios of
// scenarios.json. Reference values come from pycel_reference.py -> pycel_out.json.
//   node test/crosscheck.test.js
const fs = require("fs");
const path = require("path");
const { createEngine } = require("../engine.js");

const dataFile = path.join(__dirname, "..", "data", "workbook.json");
const refFile = path.join(__dirname, "pycel_out.json");
for (const f of [dataFile, refFile]) {
  if (!fs.existsSync(f)) {
    console.log(`skipped: ${f} not found. Run tools/export_workbook.py, then test/pycel_reference.py (see README).`);
    process.exit(0);
  }
}
const bundle = JSON.parse(fs.readFileSync(dataFile, "utf8"));
const ref = JSON.parse(fs.readFileSync(refFile, "utf8"));
const eng = createEngine(bundle);

let bad = 0, total = 0;
for (const sc of ref) {
  const inputs = {};
  for (const [k, v] of Object.entries(sc.inputs)) if (v !== null && v !== "") inputs[k] = v;
  eng.run(inputs);
  let scBad = 0, offChart = 0;
  for (const [addr, expect] of Object.entries(sc.out)) {
    total++;
    let got = eng.get(addr);
    if (eng.isErr(got)) got = String(got);
    const e = expect === null ? "" : expect, g = got === null ? "" : got;
    if (e === "") offChart++;
    const ok = typeof e === "number" && typeof g === "number" ? Math.abs(e - g) <= 1e-6 * Math.max(1, Math.abs(e)) : e === g;
    if (!ok) { scBad++; console.log("  MISMATCH", sc.name, addr, "pycel=", JSON.stringify(e), "engine=", JSON.stringify(g)); }
  }
  bad += scBad;
  console.log(`${scBad ? "FAIL" : "ok  "}  ${sc.name}  (${Object.keys(sc.out).length} outputs, ${offChart} off-chart)`);
}
console.log(`total ${total}, mismatches ${bad}`);
process.exit(bad ? 1 : 0);
