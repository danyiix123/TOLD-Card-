// C-130H TOLD card app: page 1 = inputs, page 2 = the TOLD card (front + back).
// All numbers come from the workbook's Calc sheet, evaluated by engine.js.
(function () {
  "use strict";

  const D = window.TOLD_DATA;
  const engine = window.ToldEngine.createEngine(D);
  const STORE_INPUTS = "told.inputs.v1";
  const STORE_FLEET = "told.fleet.v1";
  const STORE_EXTRA = "told.extra.v1";

  // ---------- storage (always optional) ----------
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };

  // ---------- input model ----------
  const DEFAULTS = {};
  for (const it of D.inputs) if (it.label) DEFAULTS["C" + it.row] = it.value;
  const tails = Object.keys(D.fleet).filter((a) => /^A[4-8]$/.test(a)).map((a) => D.fleet[a]);

  // field metadata: units, limits, optional, short help (labels come from the workbook)
  const META = {
    C5: { type: "tail" },
    C7: { unit: "ft", min: -1500, max: 15000 },
    C8: { unit: "inHg", min: 27, max: 31.5, step: 0.01 },
    C9: { unit: "ft", optional: true, label: "Pressure altitude override (blank = from elevation + altimeter)" },
    C10: { unit: "°C", min: -60, max: 60 },
    C11: { unit: "°", min: 0, max: 360 },
    C12: { unit: "ft", min: 1000, max: 20000 },
    C13: { unit: "%", min: -3, max: 3, step: 0.1 },
    C14: { type: "select", options: [23, 12, 5, 2] },
    C15: { unit: "0.1 in", min: 0, max: 20 },
    C16: { unit: "°", min: 0, max: 360 },
    C17: { unit: "kt", min: 0, max: 60 },
    C18: { unit: "kt", min: 0, max: 80, label: "Wind gust peak (kt; 0 if none)" },
    C20: { unit: "lb", min: 60000, max: 120000 },
    C21: { unit: "lb", min: 0, max: 70000 },
    C22: { unit: "lb", min: 0, max: 60000 },
    C23: { min: -50, max: 200 },
    C28: { unit: "°C", min: 800, max: 1077 },
    C31: { unit: "psi", type: "select", options: [2030, 3000] },
    C32: { unit: "%", type: "select", options: [50] },
    C33: { unit: "ft/NM", min: 0, max: 2000 },
    C34: { unit: "ft", min: 0, max: 10000 },
    C35: { unit: "KIAS", optional: true, label: "Acceleration check speed (blank = auto: 120/110/…/40 kt ≤ refusal − 10)" },
    C37: { unit: "lb", optional: true, label: "Landing gross weight (blank = take-off gross weight)" },
    C41: { label: "Use headwind credit (50 % of headwind) — manual: only when needed for the mission" },
  };
  // extra card-only fields (not used by the calculation)
  const EXTRA = [
    { key: "obsHeight", label: "Obstacle height (ft)", unit: "ft" },
    { key: "obsDist", label: "Obstacle distance (NM or ft)", unit: "" },
  ];

  let inputs = Object.assign({}, DEFAULTS, load(STORE_INPUTS) || {});
  let extra = Object.assign({ obsHeight: "", obsDist: "" }, load(STORE_EXTRA) || {});
  const savedFleet = load(STORE_FLEET);
  if (savedFleet) Object.assign(D.fleet, savedFleet);

  // ---------- inputs page ----------
  const form = document.getElementById("input-form");

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function fieldHtml(addr, label) {
    const m = META[addr] || {};
    const v = inputs[addr];
    const lab = m.label || label;
    let ctl;
    const opts = m.type === "tail" ? tails : m.options || D.validations[addr];
    if (opts) {
      ctl = `<select id="f-${addr}" data-addr="${addr}">` +
        opts.map((o) => `<option value="${esc(o)}"${String(o) === String(v) ? " selected" : ""}>${esc(o)}</option>`).join("") + "</select>";
    } else {
      const step = m.step || "any";
      ctl = `<input id="f-${addr}" data-addr="${addr}" type="number" inputmode="decimal" step="${step}" value="${v == null ? "" : esc(v)}"${m.optional ? ' placeholder="auto"' : ""}>`;
    }
    return `<label class="field" for="f-${addr}"><span class="flabel">${esc(lab)}</span><span class="fctl">${ctl}${m.unit ? `<span class="unit">${esc(m.unit)}</span>` : ""}</span><span class="fmsg" id="m-${addr}"></span></label>`;
  }

  function buildForm() {
    let html = "", open = false;
    for (const it of D.inputs) {
      if (it.row < 4) continue;
      if (it.section && !it.label) {
        if (open) html += "</div></fieldset>";
        html += `<fieldset class="group"><legend>${esc(it.section)}</legend><div class="grid">`;
        open = true;
        if (it.section === "Take-off planning") {
          // card-only obstacle fields live next to the gradient requirement
        }
        continue;
      }
      html += fieldHtml("C" + it.row, it.label);
    }
    if (open) html += "</div></fieldset>";
    html += `<fieldset class="group"><legend>Obstacle (shown on the card only)</legend><div class="grid">` +
      EXTRA.map((x) => `<label class="field" for="x-${x.key}"><span class="flabel">${esc(x.label)}</span><span class="fctl"><input id="x-${x.key}" data-extra="${x.key}" type="text" value="${esc(extra[x.key])}"></span></label>`).join("") +
      `</div><p class="hint">The workbook does not compute obstacle clearance (Figs 3-45…3-54). Use the obstacle clearance worksheet (Fig 10-3).</p></fieldset>`;
    html += fleetHtml();
    form.innerHTML = html;
    updateDerived();
  }

  function fleetHtml() {
    const cols = [["C", "Rosemount"], ["D", "EPCS"], ["E", "H+ pack"], ["F", "60/90 KVA"]];
    let rows = "";
    for (let r = 4; r <= 8; r++) {
      rows += `<tr><th>${esc(D.fleet["A" + r])}<small>${esc(D.fleet["B" + r] || "")}</small></th>` +
        cols.map(([c]) => `<td><select data-fleet="${c}${r}"><option${D.fleet[c + r] === "Yes" ? " selected" : ""}>Yes</option><option${D.fleet[c + r] !== "Yes" ? " selected" : ""}>No</option></select></td>`).join("") + "</tr>";
    }
    return `<details class="group fleet"><summary>Fleet configuration</summary><table><thead><tr><th>Tail</th>${cols.map((c) => `<th>${c[1]}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>` +
      `<p class="hint">Rosemount selects the (B) charts. EPCS aircraft belong in the -1-11 manual (not supplied).</p></details>`;
  }

  function readValue(el) {
    const addr = el.dataset.addr;
    const raw = el.value.trim();
    if (raw === "") return null;
    const n = Number(raw);
    if (el.tagName === "SELECT") return isNaN(n) || addr === "C5" ? raw : n;
    return isNaN(n) ? raw : n;
  }

  function validateField(addr) {
    const m = META[addr] || {}; const v = inputs[addr]; const msg = document.getElementById("m-" + addr);
    if (!msg) return true;
    let t = "";
    if (v === null || v === undefined || v === "") { if (!m.optional && !(m.type || D.validations[addr])) t = "required"; }
    else if (typeof v !== "number" && !(m.type || m.options || D.validations[addr])) t = "number required";
    else if (typeof v === "number" && ((m.min !== undefined && v < m.min) || (m.max !== undefined && v > m.max))) t = `check value (${m.min} … ${m.max})`;
    msg.textContent = t;
    msg.closest(".field").classList.toggle("bad", !!t);
    return !t;
  }

  function updateDerived() {
    // live gross weight under the weights
    const gw = (+inputs.C20 || 0) + (+inputs.C21 || 0) + (+inputs.C22 || 0);
    const m = document.getElementById("m-C22");
    if (m && !m.textContent) m.textContent = "";
    let g = document.getElementById("gw-live");
    const anchor = document.getElementById("f-C23");
    if (!g && anchor) { g = document.createElement("div"); g.id = "gw-live"; g.className = "gwlive"; anchor.closest(".field").before(g); }
    if (g) { g.textContent = "Gross weight " + fmtInt(gw) + " lb"; g.classList.toggle("bad", gw > 155000); }
    for (const a of Object.keys(DEFAULTS)) validateField(a);
  }

  form.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.dataset.addr) { inputs[el.dataset.addr] = readValue(el); save(STORE_INPUTS, inputs); updateDerived(); }
    else if (el.dataset.extra) { extra[el.dataset.extra] = el.value; save(STORE_EXTRA, extra); }
    else if (el.dataset.fleet) {
      D.fleet[el.dataset.fleet] = el.value;
      const f = {}; for (const k of Object.keys(D.fleet)) if (/^[C-F][4-8]$/.test(k)) f[k] = D.fleet[k];
      save(STORE_FLEET, f);
    }
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    if (!confirm("Reset all inputs to the workbook defaults?")) return;
    inputs = Object.assign({}, DEFAULTS); extra = { obsHeight: "", obsDist: "" };
    save(STORE_INPUTS, inputs); save(STORE_EXTRA, extra); buildForm();
  });
  document.getElementById("btn-compute").addEventListener("click", () => {
    const ok = Object.keys(DEFAULTS).map(validateField).every(Boolean);
    if (!ok) { const b = form.querySelector(".field.bad"); if (b) b.scrollIntoView({ behavior: "smooth", block: "center" }); if (!confirm("Some inputs look wrong (marked in red). Compute anyway?")) return; }
    compute(); show("card");
  });

  // ---------- navigation ----------
  function show(page) {
    document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + page));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.page === page));
    if (page === "card") compute();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll("[data-page],[data-goto]").forEach((b) => b.addEventListener("click", () => show(b.dataset.page || b.dataset.goto)));
  document.getElementById("btn-print").addEventListener("click", () => window.print());

  // ---------- formatting ----------
  function fmtInt(x) { return Math.round(x).toLocaleString("en-US"); }
  const OFF = { off: true };
  function num(addr) { const v = engine.get(addr); return typeof v === "number" && isFinite(v) ? v : OFF; }
  const isOff = (v) => v === OFF;
  // rounding: speeds ROUND (as the workbook card); minimum control speeds round UP (Part 3 examples)
  function spd(v, up) { return isOff(v) ? v : up ? Math.ceil(v - 1e-9) : Math.round(v); }
  function show0(v, f) { return isOff(v) ? '<b class="offc">OFF CHART</b>' : String(f(v)); }
  const fInt = (v) => show0(v, fmtInt);
  const fSpd = (v) => show0(v, (x) => String(x));
  const f2 = (v) => show0(v, (x) => x.toFixed(2));
  const pad3 = (x) => String(Math.round(x) % 360 === 0 && Math.round(x) !== 0 ? 360 : Math.round(x)).padStart(3, "0");
  const sign = (x, d) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d || 0);

  // ---------- card ----------
  function cell(label, value, opts) {
    opts = opts || {};
    const cls = ["c"]; if (opts.span) cls.push("s" + opts.span); if (opts.cls) cls.push(opts.cls);
    return `<div class="${cls.join(" ")}"${opts.fig ? ` data-fig="${esc(opts.fig)}"` : ""}><span class="lab">${label}</span><span class="val">${value == null ? "" : value}</span>${opts.sub ? `<span class="sub">${opts.sub}</span>` : ""}</div>`;
  }
  const head = (t, span, sub) => `<div class="c h s${span || 2}"><span>${t}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;

  function compute() {
    const inp = {};
    for (const [k, v] of Object.entries(inputs)) if (v !== null && v !== "") inp[k] = v;
    engine.run(inp);
    const R = {};
    const g = (a) => num(a);
    const gust = g("B34"); const gustInc = isOff(gust) ? 0 : gust;
    const rosemount = engine.get("B7") === 1, epcs = engine.get("B8") === 1;
    const fleetRow = engine.get("B6");

    // power blocks
    const P = {
      rp: { tq: g("B52"), tit: g("B56"), tof: g("B70") },
      mil: { tq: g("B81"), tit: g("B85"), tof: g("B99") },
      max: { tq: g("B110"), tit: g("B114"), tof: g("B128") },
    };
    const planned = inputs.C27 === "Reduced" ? "rp" : inputs.C27 === "Mil/Max Cont" ? "mil" : "max";
    const eng = inputs.C24;
    const cflB = g("B188"), cflU = g("B209"), cfl = g("B210");
    const comp = g("B35"), cross = g("B37");
    const pa = g("B11"), oat = inputs.C10, dev = g("B15");

    const vto = g("B141"), vr = g("B136"), vobs = g("B146");
    const meVto = g("B165"), meVobs = g("B169");
    const addG = (v) => (isOff(v) ? v : v + gustInc);

    // ---------- front ----------
    const tq = (b) => `${fInt(b.tq)} <span class="pct">${eng} %</span>`;
    const pblock = (b, key) => cell("TORQUE", tq(b), { span: 2, fig: "Fig 3-6", cls: key === planned ? "planned" : "" });
    const titTof = (b, key) => cell("TIT", isOff(b.tit) ? fInt(b.tit) : Math.round(b.tit), { fig: "Fig 3-6 (TIT used)", cls: key === planned ? "planned" : "" }) +
      cell("TOF", f2(b.tof), { fig: "Fig 3-8" + (inputs.C25 === "All off" ? " (all bleed off: −0.1)" : ""), cls: key === planned ? "planned" : "" });
    const gr = (a, b, fig) => cell(a, b, { span: 2, fig });
    const pair = (x, y) => (isOff(x) && isOff(y) ? fInt(x) : `${fInt(x)} / ${fInt(y)}`);
    const governing = (x) => (!isOff(cfl) && !isOff(x) && Math.abs(x - cfl) < 0.5 ? "gov" : "");

    const front = `
      <div class="title">C-130 TAKEOFF AND LANDING DATA CARD</div>
      <div class="g6">
        ${gr("PA", isOff(pa) ? fInt(pa) : fmtInt(pa) + " ft", "Standard atmosphere from elevation + altimeter (or override)")}
        ${gr("RWY HDG/LENGTH", `${pad3(inputs.C11)} / ${fmtInt(inputs.C12)}`)}
        ${gr("OPERATING WT", fmtInt(inputs.C20))}
        ${gr("OAT/DEVIATION", `${oat} / ${isOff(dev) ? "—" : sign(dev)}`, "Deviation from standard day")}
        ${gr("RCR/RSC/SLOPE", `${inputs.C14} / ${inputs.C15} / ${sign(+inputs.C13 || 0, 1)}`)}
        ${gr("FUEL WT", fmtInt(inputs.C21))}
        ${gr("OBSTACLE HEIGHT", esc(extra.obsHeight))}
        ${gr("WIND DIRECTION/VELOCITY", `${pad3(inputs.C16)} / ${inputs.C17}${+inputs.C18 > 0 ? " G" + inputs.C18 : ""}`)}
        ${gr("CARGO WT", fmtInt(inputs.C22))}
        ${gr("OBSTACLE DISTANCE", esc(extra.obsDist))}
        ${cell("COMP H/T", isOff(comp) ? "—" : (comp >= 0 ? "H " : "T ") + Math.round(Math.abs(comp)), { fig: "Runway component (steady wind; tailwind incl. gust is used in the charts)" })}
        ${cell("CROSS", isOff(cross) ? "—" : Math.round(cross), { fig: "Crosswind (steady + gust), Fig 3-11" })}
        ${gr("GROSS WT", `<span class="${num("B18") > 155000 ? "warnv" : ""}">${fmtInt(num("B18"))}</span>`)}
        ${cell("GRADIENT: FT/NM/HEIGHT 3 ENG", `${inputs.C33 ?? ""} / ${inputs.C34 ?? ""}`, { span: 3, fig: "Required gradient / height (Inputs)" })}
        ${cell("GRADIENT: FT/NM/HEIGHT 4 ENG", `${inputs.C33 ?? ""} / ${inputs.C34 ?? ""}`, { span: 3, fig: "Required gradient / height (Inputs)" })}
        ${head("REDUCED POWER", 2, planned === "rp" ? "planned" : "")}${head("MIL/MAX CONTINUOUS POWER", 2, planned === "mil" ? "planned" : "")}${head("MAXIMUM POWER", 2, planned === "max" ? "planned" : "")}
        ${pblock(P.rp, "rp")}${pblock(P.mil, "mil")}${pblock(P.max, "max")}
        ${titTof(P.rp, "rp")}${titTof(P.mil, "mil")}${titTof(P.max, "max")}
        ${cell("CFL BALANCED", fInt(cflB), { span: 2, fig: "Fig 3-33", cls: governing(cflB) })}
        ${cell("CFL UNBALANCED", fInt(cflU), { span: 2, fig: "Fig 3-34 (" + (inputs.C29 === "Yes" ? "with" : "without") + " nosewheel steering)", cls: governing(cflU) })}
        ${gr("MIN FIELD MAX EFFORT", fInt(g("B301")), "Fig 3-35")}
        ${gr("4 ENG COF & FT/NM", `${show0(g("B412"), (x) => Math.round(x))} / ${show0(g("B416"), (x) => Math.round(x))}`, "COF Fig 3-44, gradient Fig 3-55 (max-effort gradient Fig 3-56: " + show0(g("B420"), (x) => Math.round(x)).replace(/<[^>]+>/g, "") + ")")}
        ${gr("3 ENG COF & FT/NM", `${show0(g("B413"), (x) => Math.round(x))} / ${show0(g("B425"), (x) => Math.round(x))}`, "COF Fig 3-51, gradient Fig 3-58 (Mil/Max Cont TOF)")}
        ${gr("MIN FLD V<sub>MCA</sub>/V<sub>TO</sub> CORRECTED", "", "Not computed by the workbook — enter by hand if a Vmca adjustment applies")}
        ${gr("4 ENG GRD RUN/TOD", pair(g("B321"), g("B339")), "Fig 3-37")}
        ${gr("3 ENG SERVICE CEILING", fInt(g("B452")), "Fig 5-144")}
        ${gr("MAX EFFORT GRD RUN/<br>MAX EFFORT TOD", pair(g("B350"), g("B367")), "Fig 3-38")}
        ${gr("MIN FIELD 3 ENG TAKE-OFF", fInt(g("B309")), "Fig 3-36 (for approved 3-engine take-off)")}
        ${gr("2 ENG SERVICE CEILING", fInt(g("B457")), "Fig 5-144 (2-engine)")}
        ${gr("MAX EFFORT GRD RUN/<br>MAX EFFORT TOD CORRECTED", "", "Not computed by the workbook — Vmca-adjusted distance, enter by hand if applicable")}
        ${gr("SMOE", show0(g("B17"), (x) => x.toFixed(3)), "Fig 1-3 (ICAO standard atmosphere)")}
        ${gr("ACCELERATION CHECK TIME", isOff(g("B409")) ? fInt(g("B409")) : `${g("B409").toFixed(1)} <small>SEC</small> &nbsp; ${engine.get("B392")} <small>KTS</small>`, "Fig 3-40" + (rosemount ? "B" : "A") + " (100 % wind)")}
        ${gr("3 ENG GRD RUN/TOD", pair(g("B375"), g("B389")), "Fig 3-39")}
      </div>
      <div class="foot">C-130 TOLD CARD · Tail ${esc(inputs.C5)} · ${rosemount ? "Rosemount (B) charts" : "Standard (A) charts"}</div>`;

    // ---------- back ----------
    const rev = inputs.C38;
    const mark = (k) => `<span class="box">${rev === k ? "X" : ""}</span>`;
    const lgw = num("B20");
    const lspd = (base, add) => (isOff(base) ? fSpd(base) : Math.round(base + add + gustInc));
    const ldist = (d, roll) => (isOff(d) ? fInt(d) : fmtInt(d)) + (isOff(roll) ? "" : `<span class="sub">roll ${fmtInt(roll)}</span>`);
    const meRot = isOff(meVto) ? meVto : meVto - 5;
    const climb3 = g("B445"), climb4 = g("B442");
    const back = `
      <div class="title">C-130 TAKEOFF AND LANDING DATA CARD</div>
      <div class="g6">
        ${gr("RP TIT", planned === "rp" && !isOff(P.rp.tit) ? Math.round(P.rp.tit) : "", "Reduced power TIT (blank unless reduced power is planned)")}
        ${gr("TORQUE", `${fInt(P[planned].tq)} <span class="pct">${eng} %</span>`, "Planned take-off power: " + inputs.C27)}
        ${gr("MAX TORQUE", `${fInt(P.max.tq)} <span class="pct">${eng} %</span>`, "Fig 3-6, maximum power")}
        ${head("MINIMUM CONTROL SPEEDS")}${head("NORMAL TAKEOFF SPEEDS")}${head("MAX EFFT TAKEOFF SPEEDS")}
        ${gr("V<sub>MCG</sub>", fSpd(spd(g("B153"), true)), "Fig 3-18 " + (inputs.C29 === "Yes" ? "with" : "without") + " nosewheel steering (rounded up)")}
        ${gr("REFUSAL", fSpd(spd(g("B249"))), "Fig 3-13" + (rosemount ? "B" : "A") + " (planned power TOF)")}
        ${gr("REFUSAL", fSpd(spd(g("B286"))), "Fig 3-13" + (rosemount ? "B" : "A") + " (maximum power TOF)")}
        ${gr("V<sub>MCA</sub> IN GROUND EFFECT (1 ENG INOP)", fSpd(spd(g("B156"), true)), "Fig 3-19 (rounded up)")}
        ${cell("ROTATION", fSpd(spd(addG(vr))), { fig: "Fig 3-14 + gust " + gustInc + " kt" })}
        ${cell("TAKEOFF", fSpd(spd(addG(vto))), { fig: "Fig 3-15 + gust " + gustInc + " kt" })}
        ${cell("ROTATION", fSpd(spd(addG(meRot))), { fig: "Max effort take-off speed − 5 kt (Part 3) + gust" })}
        ${cell("TAKEOFF", fSpd(spd(addG(meVto))), { fig: "Fig 3-17 + gust " + gustInc + " kt" })}
        ${gr("V<sub>MCA</sub> OUT OF GROUND EFFECT (1 ENG INOP)", fSpd(spd(g("B159"), true)), "Fig 3-20 (rounded up)")}
        ${gr("OBSTACLE CLEARANCE", fSpd(spd(addG(vobs))), "Fig 3-16 + gust")}
        ${gr("OBSTACLE CLEARANCE", fSpd(spd(addG(meVobs))), "Fig 3-17 + gust")}
        ${gr("V<sub>MCA</sub> OUT OF GROUND EFFECT (2 ENG INOP)", fSpd(spd(g("B162"), true)), "Fig 3-20 (rounded up)")}
        ${gr("3 ENG CLIMB", fSpd(spd(climb3)), "Fig 4-15 (uncorrected — see README)")}
        ${gr("3 ENG CLIMB", fSpd(spd(climb3)), "Fig 4-15 (uncorrected)")}
        ${gr("", "")}
        ${gr("4 ENG CLIMB", fSpd(spd(climb4)), "Fig 4-7")}
        ${gr("4 ENG CLIMB", fSpd(spd(climb4)), "Fig 4-7")}
      </div>
      <div class="ldghead">LANDING DATA FOR FLAP SETTINGS ${mark("4 REV")} 4/REV ${mark("2 REV / 2 GI")} 2/REV ${mark("4 GI")} 4/GND IDLE</div>
      <div class="g4">
        ${cell("GROSS WEIGHT", isOff(lgw) ? "" : fmtInt(lgw * 1000), { span: 4 })}
        ${head("MAX EFFORT 100%", 1)}${head("100%", 1)}${head("50%", 1)}${head("0%", 1)}
        ${cell("APPROACH", lspd(g("B485"), 10), { fig: "Threshold (max effort) + 10 kt + gust" })}
        ${cell("APPROACH", lspd(g("B467"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust" })}
        ${cell("APPROACH", lspd(g("B473"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust" })}
        ${cell("APPROACH", lspd(g("B479"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust" })}
        ${cell("THRESHOLD", lspd(g("B485"), 0), { fig: "Fig 9-3 max effort line + gust" })}
        ${cell("THRESHOLD", lspd(g("B467"), 0), { fig: "Fig 9-3 + gust" })}
        ${cell("THRESHOLD", lspd(g("B473"), 0), { fig: "Fig 9-3 + gust" })}
        ${cell("THRESHOLD", lspd(g("B479"), 0), { fig: "Fig 9-3 + gust" })}
        ${cell("TOUCHDOWN", lspd(g("B470"), 0), { fig: "Fig 9-4 (same as 100 %) + gust" })}
        ${cell("TOUCHDOWN", lspd(g("B470"), 0), { fig: "Fig 9-4 + gust" })}
        ${cell("TOUCHDOWN", lspd(g("B476"), 0), { fig: "Fig 9-4 + gust" })}
        ${cell("TOUCHDOWN", lspd(g("B482"), 0), { fig: "Fig 9-4 + gust" })}
        ${cell("LANDING GND ROLL", fInt(g("B517")), { fig: "Fig 9-6, 100 % flaps" })}
        ${cell("LANDING DISTANCE", ldist(g("B501"), g("B517")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6" })}
        ${cell("LANDING DISTANCE", ldist(g("B533"), g("B549")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6" })}
        ${cell("LANDING DISTANCE", ldist(g("B565"), g("B581")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6" })}
      </div>
      <div class="foot">C-130 TOLD CARD</div>`;

    document.getElementById("card-front").innerHTML = front;
    document.getElementById("card-back").innerHTML = back;

    // ---------- banners + checks ----------
    const banners = [];
    if (fleetRow === undefined || engine.isErr(fleetRow)) banners.push(["bad", "Tail number not found in the fleet table."]);
    if (epcs) banners.push(["warn", "EPCS aircraft — performance belongs in the -1-11 manual (not supplied). Values use the -1-1 and must be verified."]);
    if (num("B18") > 155000) banners.push(["bad", "Gross weight exceeds 155,000 lb."]);
    if (inputs.C29 === "Yes" && +inputs.C14 !== 23) banners.push(["warn", "Nosewheel-steering data may only be used on a dry runway with RCR 23 (Part 3)."]);
    if (+inputs.C15 > 0 && +inputs.C14 !== 23) banners.push(["warn", "Apply either RCR or RSC, not both — a measurable RSC takes precedence (Part 3)."]);
    const offList = [...document.querySelectorAll("#card-front .offc, #card-back .offc")].length;
    if (offList) banners.push(["warn", `${offList} value(s) are OFF CHART — the manual gives no value for these inputs.`]);
    document.getElementById("banners").innerHTML = banners.map(([k, t]) => `<div class="banner ${k}">${esc(t)}</div>`).join("");

    const C = [];
    const chk = (name, ok, detail) => C.push({ name, ok, detail });
    const runway = +inputs.C12;
    chk("Gross weight ≤ 155,000 lb", num("B18") <= 155000);
    chk("Critical field length ≤ runway available", isOff(cfl) ? null : cfl <= runway, isOff(cfl) ? "off chart" : `${fmtInt(cfl)} ft vs ${fmtInt(runway)} ft`);
    chk("Min field max effort ≤ runway available", isOff(g("B301")) ? null : g("B301") <= runway);
    chk("3-eng gradient ≥ required", isOff(g("B425")) ? null : g("B425") >= +inputs.C33, isOff(g("B425")) ? "off chart" : `${Math.round(g("B425"))} vs ${inputs.C33} ft/NM`);
    chk("4-eng gradient ≥ required", isOff(g("B416")) ? null : g("B416") >= +inputs.C33);
    const vtoG = addG(vto), vref = g("B249");
    chk("Refusal ≥ take-off speed (else acceleration check time required)", isOff(vref) || isOff(vtoG) ? null : vref >= vtoG, isOff(vref) || isOff(vtoG) ? "" : `${Math.round(vref)} vs ${Math.round(vtoG)} KIAS`);
    // Part 3 decision criteria: Vrot below Vmcg is allowed (normal at light weight); it only
    // means a stop is required if an engine fails below Vmcg. Shown as a note, never NO-GO.
    {
      const vmcg = g("B153"), vrG = addG(vr);
      if (isOff(vrG) || isOff(vmcg)) chk("Rotation vs Vmcg", null);
      else if (vrG >= vmcg) chk("Rotation ≥ Vmcg", true, `${Math.round(vrG)} vs ${Math.ceil(vmcg - 1e-9)} KIAS`);
      else C.push({ name: "Rotation below Vmcg: take-off authorized", ok: "info",
        detail: `Vr ${Math.round(vrG)} < Vmcg ${Math.ceil(vmcg - 1e-9)} KIAS. If an engine fails below Vmcg, stop (Part 3). The unbalanced CFL (Fig 3-34) already accounts for this.` });
    }
    chk("Refusal ≥ Vmcg", isOff(vref) || isOff(g("B153")) ? null : vref >= g("B153"), "Part 3 decision criteria: if Vmcg > refusal, reduce weight, max effort or NWS data");
    const xw = g("B460"), xl = g("B461");
    chk("Crosswind ≤ max recommended (take-off, Fig 3-12)", isOff(xw) || isOff(cross) ? null : cross <= xw, isOff(xw) ? "" : `${Math.round(cross)} vs ${Math.round(xw)} kt`);
    chk("Crosswind ≤ max recommended (landing, Fig 9-2)", isOff(xl) || isOff(cross) ? null : cross <= xl, isOff(xl) ? "" : `${Math.round(cross)} vs ${Math.round(xl)} kt`);
    chk("Landing distance 100 % ≤ runway available", isOff(g("B501")) ? null : g("B501") <= runway);
    document.getElementById("checks").innerHTML = "<h2>Go / no-go checks</h2>" + C.map((c) =>
      `<div class="chk ${c.ok === "info" ? "info" : c.ok === null ? "na" : c.ok ? "go" : "nogo"}"><span class="st">${c.ok === "info" ? "NOTE" : c.ok === null ? "CHECK" : c.ok ? "GO" : "NO-GO"}</span><span>${esc(c.name)}${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</span></div>`).join("");
  }

  // ---------- figure tips ----------
  const tip = document.getElementById("tip");
  document.addEventListener("click", (ev) => {
    const c = ev.target.closest("[data-fig]");
    if (!c) { tip.hidden = true; return; }
    tip.textContent = c.dataset.fig; tip.hidden = false;
    const r = c.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - 268, r.left)) + "px";
    tip.style.top = (window.scrollY + r.bottom + 4) + "px";
  });

  buildForm();
  // expose for testing
  window.__told = { compute, engine, inputs: () => inputs };
})();
