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
    compute(); setView(false); show("card");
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
  // simple card first; "Details" shows the full TOLD card
  const pageCard = document.getElementById("page-card"), detailsBtn = document.getElementById("btn-details");
  function setView(detailed) {
    pageCard.classList.toggle("detailed", detailed);
    detailsBtn.textContent = detailed ? "Simple card" : "Details";
    detailsBtn.setAttribute("aria-pressed", detailed ? "true" : "false");
  }
  detailsBtn.addEventListener("click", () => { setView(!pageCard.classList.contains("detailed")); window.scrollTo(0, 0); });
  setView(false);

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
    return `<div class="${cls.join(" ")}"${opts.fig ? ` data-fig="${esc(opts.fig)}"` : ""}${opts.src ? ` data-src="${[].concat(opts.src).join(",")}"` : ""}><span class="lab">${label}</span><span class="val">${value == null ? "" : value}</span>${opts.sub ? `<span class="sub">${opts.sub}</span>` : ""}</div>`;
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
    const SRC = { rp: ["B52", "B56", "B70"], mil: ["B81", "B85", "B99"], max: ["B110", "B114", "B128"] };
    const pblock = (b, key) => cell("TORQUE", tq(b), { span: 2, fig: "Fig 3-6", cls: key === planned ? "planned" : "", src: SRC[key][0] });
    const titTof = (b, key) => cell("TIT", isOff(b.tit) ? fInt(b.tit) : Math.round(b.tit), { fig: "Fig 3-6 (TIT used)", cls: key === planned ? "planned" : "", src: SRC[key][1] }) +
      cell("TOF", f2(b.tof), { fig: "Fig 3-8" + (inputs.C25 === "All off" ? " (all bleed off: −0.1)" : ""), cls: key === planned ? "planned" : "", src: SRC[key][2] });
    const gr = (a, b, fig, src) => cell(a, b, { span: 2, fig, src });
    const pair = (x, y) => (isOff(x) && isOff(y) ? fInt(x) : `${fInt(x)} / ${fInt(y)}`);
    const governing = (x) => (!isOff(cfl) && !isOff(x) && Math.abs(x - cfl) < 0.5 ? "gov" : "");

    const front = `
      <div class="title">C-130 TAKEOFF AND LANDING DATA CARD</div>
      <div class="g6">
        ${gr("PA", isOff(pa) ? fInt(pa) : fmtInt(pa) + " ft", "Standard atmosphere from elevation + altimeter (or override)", "B11")}
        ${gr("RWY HDG/LENGTH", `${pad3(inputs.C11)} / ${fmtInt(inputs.C12)}`)}
        ${gr("OPERATING WT", fmtInt(inputs.C20))}
        ${gr("OAT/DEVIATION", `${oat} / ${isOff(dev) ? "—" : sign(dev)}`, "Deviation from standard day", "B15")}
        ${gr("RCR/RSC/SLOPE", `${inputs.C14} / ${inputs.C15} / ${sign(+inputs.C13 || 0, 1)}`)}
        ${gr("FUEL WT", fmtInt(inputs.C21))}
        ${gr("OBSTACLE HEIGHT", esc(extra.obsHeight))}
        ${gr("WIND DIRECTION/VELOCITY", `${pad3(inputs.C16)} / ${inputs.C17}${+inputs.C18 > 0 ? " G" + inputs.C18 : ""}`)}
        ${gr("CARGO WT", fmtInt(inputs.C22))}
        ${gr("OBSTACLE DISTANCE", esc(extra.obsDist))}
        ${cell("COMP H/T", isOff(comp) ? "—" : (comp >= 0 ? "H " : "T ") + Math.round(Math.abs(comp)), { fig: "Runway component (steady wind; tailwind incl. gust is used in the charts)", src: ["B35", "B36"] })}
        ${cell("CROSS", isOff(cross) ? "—" : Math.round(cross), { fig: "Crosswind (steady + gust), Fig 3-11", src: "B37" })}
        ${gr("GROSS WT", `<span class="${num("B18") > 155000 ? "warnv" : ""}">${fmtInt(num("B18"))}</span>`, "Operating + fuel + cargo", "B18")}
        ${cell("GRADIENT: FT/NM/HEIGHT 3 ENG", `${inputs.C33 ?? ""} / ${inputs.C34 ?? ""}`, { span: 3, fig: "Required gradient / height (Inputs)" })}
        ${cell("GRADIENT: FT/NM/HEIGHT 4 ENG", `${inputs.C33 ?? ""} / ${inputs.C34 ?? ""}`, { span: 3, fig: "Required gradient / height (Inputs)" })}
        ${head("REDUCED POWER", 2, planned === "rp" ? "planned" : "")}${head("MIL/MAX CONTINUOUS POWER", 2, planned === "mil" ? "planned" : "")}${head("MAXIMUM POWER", 2, planned === "max" ? "planned" : "")}
        ${pblock(P.rp, "rp")}${pblock(P.mil, "mil")}${pblock(P.max, "max")}
        ${titTof(P.rp, "rp")}${titTof(P.mil, "mil")}${titTof(P.max, "max")}
        ${cell("CFL BALANCED", fInt(cflB), { span: 2, fig: "Fig 3-33", cls: governing(cflB), src: "B188" })}
        ${cell("CFL UNBALANCED", fInt(cflU), { span: 2, fig: "Fig 3-34 (" + (inputs.C29 === "Yes" ? "with" : "without") + " nosewheel steering)", cls: governing(cflU), src: "B209" })}
        ${gr("MIN FIELD MAX EFFORT", fInt(g("B301")), "Fig 3-35", "B301")}
        ${gr("4 ENG COF & FT/NM", `${show0(g("B412"), (x) => Math.round(x))} / ${show0(g("B416"), (x) => Math.round(x))}`, "COF Fig 3-44, gradient Fig 3-55 (max-effort gradient Fig 3-56: " + show0(g("B420"), (x) => Math.round(x)).replace(/<[^>]+>/g, "") + ")", ["B412", "B416"])}
        ${gr("3 ENG COF & FT/NM", `${show0(g("B413"), (x) => Math.round(x))} / ${show0(g("B425"), (x) => Math.round(x))}`, "COF Fig 3-51, gradient Fig 3-58 (Mil/Max Cont TOF)", ["B413", "B425"])}
        ${gr("MIN FLD V<sub>MCA</sub>/V<sub>TO</sub> CORRECTED", "", "Not computed by the workbook — enter by hand if a Vmca adjustment applies")}
        ${gr("4 ENG GRD RUN/TOD", pair(g("B321"), g("B339")), "Fig 3-37", ["B321", "B339"])}
        ${gr("3 ENG SERVICE CEILING", fInt(g("B452")), "Fig 5-144", "B452")}
        ${gr("MAX EFFORT GRD RUN/<br>MAX EFFORT TOD", pair(g("B350"), g("B367")), "Fig 3-38", ["B350", "B367"])}
        ${gr("MIN FIELD 3 ENG TAKE-OFF", fInt(g("B309")), "Fig 3-36 (for approved 3-engine take-off)", "B309")}
        ${gr("2 ENG SERVICE CEILING", fInt(g("B457")), "Fig 5-144 (2-engine)", "B457")}
        ${gr("MAX EFFORT GRD RUN/<br>MAX EFFORT TOD CORRECTED", "", "Not computed by the workbook — Vmca-adjusted distance, enter by hand if applicable")}
        ${gr("SMOE", show0(g("B17"), (x) => x.toFixed(3)), "Fig 1-3 (ICAO standard atmosphere)", "B17")}
        ${gr("ACCELERATION CHECK TIME", isOff(g("B409")) ? fInt(g("B409")) : `${g("B409").toFixed(1)} <small>SEC</small> &nbsp; ${engine.get("B392")} <small>KTS</small>`, "Fig 3-40" + (rosemount ? "B" : "A") + " (100 % wind)", ["B409", "B392"])}
        ${gr("3 ENG GRD RUN/TOD", pair(g("B375"), g("B389")), "Fig 3-39", ["B375", "B389"])}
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
        ${gr("RP TIT", planned === "rp" && !isOff(P.rp.tit) ? Math.round(P.rp.tit) : "", "Reduced power TIT (blank unless reduced power is planned)", "B56")}
        ${gr("TORQUE", `${fInt(P[planned].tq)} <span class="pct">${eng} %</span>`, "Planned take-off power: " + inputs.C27, SRC[planned][0])}
        ${gr("MAX TORQUE", `${fInt(P.max.tq)} <span class="pct">${eng} %</span>`, "Fig 3-6, maximum power", "B110")}
        ${head("MINIMUM CONTROL SPEEDS")}${head("NORMAL TAKEOFF SPEEDS")}${head("MAX EFFT TAKEOFF SPEEDS")}
        ${gr("V<sub>MCG</sub>", fSpd(spd(g("B153"), true)), "Fig 3-18 " + (inputs.C29 === "Yes" ? "with" : "without") + " nosewheel steering (rounded up)", "B153")}
        ${gr("REFUSAL", fSpd(spd(g("B249"))), "Fig 3-13" + (rosemount ? "B" : "A") + " (planned power TOF)", "B249")}
        ${gr("REFUSAL", fSpd(spd(g("B286"))), "Fig 3-13" + (rosemount ? "B" : "A") + " (maximum power TOF)", "B286")}
        ${gr("V<sub>MCA</sub> IN GROUND EFFECT (1 ENG INOP)", fSpd(spd(g("B156"), true)), "Fig 3-19 (rounded up)", "B156")}
        ${cell("ROTATION", fSpd(spd(addG(vr))), { fig: "Fig 3-14 + gust " + gustInc + " kt", src: ["B136", "B34"] })}
        ${cell("TAKEOFF", fSpd(spd(addG(vto))), { fig: "Fig 3-15 + gust " + gustInc + " kt", src: ["B141", "B34"] })}
        ${cell("ROTATION", fSpd(spd(addG(meRot))), { fig: "Max effort take-off speed − 5 kt (Part 3) + gust", src: ["B165", "B34"] })}
        ${cell("TAKEOFF", fSpd(spd(addG(meVto))), { fig: "Fig 3-17 + gust " + gustInc + " kt", src: ["B165", "B34"] })}
        ${gr("V<sub>MCA</sub> OUT OF GROUND EFFECT (1 ENG INOP)", fSpd(spd(g("B159"), true)), "Fig 3-20 (rounded up)", "B159")}
        ${gr("OBSTACLE CLEARANCE", fSpd(spd(addG(vobs))), "Fig 3-16 + gust", ["B146", "B34"])}
        ${gr("OBSTACLE CLEARANCE", fSpd(spd(addG(meVobs))), "Fig 3-17 + gust", ["B169", "B34"])}
        ${gr("V<sub>MCA</sub> OUT OF GROUND EFFECT (2 ENG INOP)", fSpd(spd(g("B162"), true)), "Fig 3-20 (rounded up)", "B162")}
        ${gr("3 ENG CLIMB", fSpd(spd(climb3)), "Fig 4-15 (uncorrected — see README)", "B445")}
        ${gr("3 ENG CLIMB", fSpd(spd(climb3)), "Fig 4-15 (uncorrected)", "B445")}
        ${gr("", "")}
        ${gr("4 ENG CLIMB", fSpd(spd(climb4)), "Fig 4-7", "B442")}
        ${gr("4 ENG CLIMB", fSpd(spd(climb4)), "Fig 4-7", "B442")}
      </div>
      <div class="ldghead">LANDING DATA FOR FLAP SETTINGS ${mark("4 REV")} 4/REV ${mark("2 REV / 2 GI")} 2/REV ${mark("4 GI")} 4/GND IDLE</div>
      <div class="g4">
        ${cell("GROSS WEIGHT", isOff(lgw) ? "" : fmtInt(lgw * 1000), { span: 4, fig: "Landing gross weight", src: "B20" })}
        ${head("MAX EFFORT 100%", 1)}${head("100%", 1)}${head("50%", 1)}${head("0%", 1)}
        ${cell("APPROACH", lspd(g("B485"), 10), { fig: "Threshold (max effort) + 10 kt + gust", src: ["B485", "B34"] })}
        ${cell("APPROACH", lspd(g("B467"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust", src: ["B467", "B34"] })}
        ${cell("APPROACH", lspd(g("B473"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust", src: ["B473", "B34"] })}
        ${cell("APPROACH", lspd(g("B479"), 10), { fig: "Fig 9-3 threshold + 10 kt + gust", src: ["B479", "B34"] })}
        ${cell("THRESHOLD", lspd(g("B485"), 0), { fig: "Fig 9-3 max effort line + gust", src: ["B485", "B34"] })}
        ${cell("THRESHOLD", lspd(g("B467"), 0), { fig: "Fig 9-3 + gust", src: ["B467", "B34"] })}
        ${cell("THRESHOLD", lspd(g("B473"), 0), { fig: "Fig 9-3 + gust", src: ["B473", "B34"] })}
        ${cell("THRESHOLD", lspd(g("B479"), 0), { fig: "Fig 9-3 + gust", src: ["B479", "B34"] })}
        ${cell("TOUCHDOWN", lspd(g("B470"), 0), { fig: "Fig 9-4 (same as 100 %) + gust", src: ["B470", "B34"] })}
        ${cell("TOUCHDOWN", lspd(g("B470"), 0), { fig: "Fig 9-4 + gust", src: ["B470", "B34"] })}
        ${cell("TOUCHDOWN", lspd(g("B476"), 0), { fig: "Fig 9-4 + gust", src: ["B476", "B34"] })}
        ${cell("TOUCHDOWN", lspd(g("B482"), 0), { fig: "Fig 9-4 + gust", src: ["B482", "B34"] })}
        ${cell("LANDING GND ROLL", fInt(g("B517")), { fig: "Fig 9-6, 100 % flaps", src: "B517" })}
        ${cell("LANDING DISTANCE", ldist(g("B501"), g("B517")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6", src: ["B501", "B517"] })}
        ${cell("LANDING DISTANCE", ldist(g("B533"), g("B549")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6", src: ["B533", "B549"] })}
        ${cell("LANDING DISTANCE", ldist(g("B565"), g("B581")), { fig: "Fig 9-5 (50 ft), roll Fig 9-6", src: ["B565", "B581"] })}
      </div>
      <div class="foot">C-130 TOLD CARD</div>`;

    document.getElementById("card-front").innerHTML = front;
    document.getElementById("card-back").innerHTML = back;

    // ---------- simple card (flight engineers' everyday card) ----------
    // Same values and sources as the detailed card; tap any value for its chart.
    const ln = (label, value, o) => {
      o = o || {};
      const src = o.src ? ` data-src="${[].concat(o.src).join(",")}"` : "";
      const fig = o.fig ? ` data-fig="${esc(o.fig)}"` : "";
      return `<div class="c sl${o.cls ? " " + o.cls : ""}"${src}${fig}><span class="lab">${label}</span><span class="val">${value == null || value === "" ? "&nbsp;" : value}</span>${o.unit ? `<span class="u">${o.unit}</span>` : ""}</div>`;
    };
    const box = (label, value, o) => cell(label, value, o);
    const windTxt = `${pad3(inputs.C16)}`, windKt = `${inputs.C17}${+inputs.C18 > 0 ? " G" + inputs.C18 : ""}`;
    const act = g("B409"), actSpd = engine.get("B392");
    const tofTxt = show0(P[planned].tof, (x) => x.toFixed(2));
    const sFront = `
      <div class="sf-brand"><span>TOLD</span><b>C-130H</b></div>
      <div class="sf-frame">
        <div class="sf-title">TAKE-OFF AND LANDING DATA CARD</div>
        <div class="sf-sec">CONDITIONS</div>
        <div class="sf-cols">
          <div>
            ${ln("PA", isOff(pa) ? fInt(pa) : fmtInt(pa), { unit: "ft", src: "B11", fig: "Pressure altitude: elevation + altimeter (or override)" })}
            ${ln("OAT", oat, { unit: "°C" })}
            ${ln("RUNWAY HDG", pad3(inputs.C11))}
            ${ln("LENGTH", fmtInt(inputs.C12), { unit: "ft" })}
            ${ln("RCR/RSC", `${inputs.C14} / ${inputs.C15}`)}
            ${ln("SLOPE", sign(+inputs.C13 || 0, 1), { unit: "%" })}
          </div>
          <div>
            <div class="c sl wind"><span class="lab">WIND</span><span class="val">${windTxt}</span><span class="lab at">AT</span><span class="val">${windKt}</span><span class="u">KTS</span></div>
            ${ln("OPER WT", fmtInt(inputs.C20))}
            ${ln("FUEL WT", fmtInt(inputs.C21))}
            ${ln("CARGO WT", +inputs.C22 ? fmtInt(inputs.C22) : "—")}
            ${ln("GROSS WT", `<span class="${num("B18") > 155000 ? "warnv" : ""}">${fmtInt(num("B18"))}</span>`, { src: "B18", fig: "Operating + fuel + cargo" })}
          </div>
        </div>
        <div class="sf-sec">COMPUTATIONS</div>
        ${ln("TORQUE", `${fInt(P[planned].tq)} <span class="pct">${inputs.C27} · ${eng} %</span>`, { src: SRC[planned][0], fig: "Fig 3-6, planned take-off power (" + inputs.C27 + ")" })}
        ${ln("TAKE-OFF FACTOR", tofTxt, { src: SRC[planned][2], fig: "Fig 3-8" })}
        ${ln("CRITICAL FIELD LENGTH", fInt(cfl), { unit: "ft", src: "B210", fig: "Fig 3-33 / 3-34 (governing)" })}
        ${ln("MIN FIELD LENGTH FOR<br>MAX EFFORT TAKE-OFF", fInt(g("B301")), { unit: "ft", src: "B301", fig: "Fig 3-35" })}
        ${ln("GROUND RUN", fInt(g("B321")), { unit: "ft", src: "B321", fig: "Fig 3-37 (4 engines)" })}
        ${ln("ACCELERATION CHECK TIME", isOff(act) ? fInt(act) : act.toFixed(1), { unit: "SEC", src: ["B409", "B392"], fig: "Fig 3-40" + (rosemount ? "B" : "A") })}
        <div class="c sl from"><span class="lab">(FROM</span><span class="val small">brake release</span><span class="lab at">TO</span><span class="val">${actSpd === "" || actSpd == null ? "&nbsp;" : esc(actSpd)}</span><span class="u">KTS)</span></div>
      </div>`;
    const titled = (html, t) => html.replace('<div class="c"', `<div class="c" data-title="${esc(t)}"`);
    const lsp = (base, add, src, fig, t) => titled(box("", lspd(base, add), { src, fig }), t);
    const sBack = `
      <div class="sf-brand"><span>TOLD</span><b>C-130H</b></div>
      <div class="sf-frame">
        <div class="sf-title">TAKE-OFF</div>
        <div class="sf-g2">
          ${box("TORQUE", fInt(P[planned].tq), { src: SRC[planned][0], fig: "Fig 3-6, planned take-off power (" + inputs.C27 + ")" })}
          ${box("GROUND MINIMUM CONTROL SPEED", fSpd(spd(g("B153"), true)), { src: "B153", fig: "Fig 3-18 " + (inputs.C29 === "Yes" ? "with" : "without") + " nosewheel steering (rounded up)" })}
        </div>
        <div class="sf-sub">AIR MINIMUM CONTROL SPEED</div>
        <div class="sf-g3">
          ${box("IN GROUND EFFECT<br>1-ENGINE INOP", fSpd(spd(g("B156"), true)), { src: "B156", fig: "Fig 3-19 (rounded up)" })}
          ${box("OUT OF GROUND EFFECT<br>1-ENGINE INOP", fSpd(spd(g("B159"), true)), { src: "B159", fig: "Fig 3-20 (rounded up)" })}
          ${box("OUT OF GROUND EFFECT<br>2-ENGINES INOP", fSpd(spd(g("B162"), true)), { src: "B162", fig: "Fig 3-20 (rounded up)" })}
        </div>
        <div class="sf-g2">
          ${box("REFUSAL", fSpd(spd(g("B249"))), { src: "B249", fig: "Fig 3-13" + (rosemount ? "B" : "A") + " (planned power)" })}
          ${box("TAKE-OFF", fSpd(spd(addG(vto))), { src: ["B141", "B34"], fig: "Fig 3-15 + gust " + gustInc + " kt" })}
          ${box("OBS CLEAR", fSpd(spd(addG(vobs))), { src: ["B146", "B34"], fig: "Fig 3-16 + gust " + gustInc + " kt" })}
          ${box("3 ENG CLIMB", fSpd(spd(climb3)), { src: "B445", fig: "Fig 4-15" })}
        </div>
        <div class="sf-title">LANDING</div>
        <div class="sf-sub">LANDING SPEEDS${lgw !== OFF && !isOff(lgw) ? ` <small>· GW ${fmtInt(lgw * 1000)} lb</small>` : ""}</div>
        <div class="sf-tab">
          <div class="c h"><span>FLAPS</span></div><div class="c h"><span>APPROACH</span></div><div class="c h"><span>THRESHOLD</span></div><div class="c h"><span>TOUCHDOWN</span></div>
          <div class="c h"><span>100%</span></div>${lsp(g("B467"), 10, ["B467", "B34"], "Fig 9-3 threshold + 10 kt + gust", "APPROACH · 100 % FLAPS")}${lsp(g("B467"), 0, ["B467", "B34"], "Fig 9-3 + gust", "THRESHOLD · 100 % FLAPS")}${lsp(g("B470"), 0, ["B470", "B34"], "Fig 9-4 + gust", "TOUCHDOWN · 100 % FLAPS")}
          <div class="c h"><span>50%</span></div>${lsp(g("B473"), 10, ["B473", "B34"], "Fig 9-3 threshold + 10 kt + gust", "APPROACH · 50 % FLAPS")}${lsp(g("B473"), 0, ["B473", "B34"], "Fig 9-3 + gust", "THRESHOLD · 50 % FLAPS")}${lsp(g("B476"), 0, ["B476", "B34"], "Fig 9-4 + gust", "TOUCHDOWN · 50 % FLAPS")}
          <div class="c h"><span>0%</span></div>${lsp(g("B479"), 10, ["B479", "B34"], "Fig 9-3 threshold + 10 kt + gust", "APPROACH · 0 % FLAPS")}${lsp(g("B479"), 0, ["B479", "B34"], "Fig 9-3 + gust", "THRESHOLD · 0 % FLAPS")}${lsp(g("B482"), 0, ["B482", "B34"], "Fig 9-4 + gust", "TOUCHDOWN · 0 % FLAPS")}
        </div>
        <div class="sf-sub">DISTANCE/GROUND ROLL</div>
        <div class="sf-rev">2 REV <span class="box">${rev === "2 REV / 2 GI" ? "X" : ""}</span>${rev === "4 GI" ? ` 4 GND IDLE <span class="box">X</span>` : ""} 4 REV <span class="box">${rev === "4 REV" ? "X" : ""}</span></div>
        <div class="sf-tab">
          <div class="c h"><span>FLAPS</span></div><div class="c h"><span>100%</span></div><div class="c h"><span>50%</span></div><div class="c h"><span>0%</span></div>
          <div class="c h"><span>LDG DIST<br>(50 FT)</span></div>${titled(box("", fInt(g("B501")), { src: "B501", fig: "Fig 9-5 (50 ft), 100 % flaps" }), "LANDING DISTANCE (50 FT) · 100 % FLAPS")}${titled(box("", fInt(g("B533")), { src: "B533", fig: "Fig 9-5 (50 ft), 50 % flaps" }), "LANDING DISTANCE (50 FT) · 50 % FLAPS")}${titled(box("", fInt(g("B565")), { src: "B565", fig: "Fig 9-5 (50 ft), 0 % flaps" }), "LANDING DISTANCE (50 FT) · 0 % FLAPS")}
          <div class="c h"><span>GROUND<br>ROLL</span></div>${titled(box("", fInt(g("B517")), { src: "B517", fig: "Fig 9-6, 100 % flaps" }), "GROUND ROLL · 100 % FLAPS")}${titled(box("", fInt(g("B549")), { src: "B549", fig: "Fig 9-6, 50 % flaps" }), "GROUND ROLL · 50 % FLAPS")}${titled(box("", fInt(g("B581")), { src: "B581", fig: "Fig 9-6, 0 % flaps" }), "GROUND ROLL · 0 % FLAPS")}
        </div>
      </div>`;
    document.getElementById("simple-front").innerHTML = sFront;
    document.getElementById("simple-back").innerHTML = sBack;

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

  // ---------- "how was this computed?" ----------
  // Tapping a card box lists the inputs and every Calc-sheet step its value depended on
  // in this run (the branch actually taken), in workbook order, with the chart used.
  const sheet = document.getElementById("trace");
  const inputLabel = {};
  for (const it of D.inputs) if (it.label) inputLabel["C" + it.row] = (META["C" + it.row] && META["C" + it.row].label) || it.label;
  const NOISE = /^constant |\(1\/0\)$|^Fleet row$/;

  function fmtTrace(v) {
    if (v === null || v === undefined || v === "") return '<span class="offc">off chart</span>';
    if (engine.isErr(v)) return '<span class="offc">' + esc(String(v)) + "</span>";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (typeof v !== "number") return esc(v);
    const a = Math.abs(v);
    if (a >= 1000) return Math.round(v).toLocaleString("en-US");
    if (a >= 100) return (Math.round(v * 10) / 10).toString();
    return (Math.round(v * 1000) / 1000).toString();
  }
  function figOf(r) {
    const c = D.values["C" + r];
    if (typeof c !== "string") return "";
    const m = /\(Fig ([^)]+)\)/.exec(c);
    return m ? "Fig " + m[1] : c.startsWith("axis:") ? "" : c;
  }

  // ----- drawn chart path -----
  // For each workbook table on the trace that has chart geometry (data/charts.js), draw the
  // reading path on the manual's figure: enter the axis, cross each curve, read the result.
  const CH = window.TOLD_CHARTS || { figures: {}, tables: {} };
  const tableOf = (r) => { const c = D.values["C" + r]; const m = typeof c === "string" && /^(T[\w.-]+)\s/.exec(c); return m ? m[1] : null; };
  const firstRef = (f, re) => { const m = re.exec(D.formulas[f] || ""); return m ? m[1] : null; };
  const nfmt = (v, d) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toString());

  // Workbook rows that convert a physical value to a page coordinate ("axis: value -> page")
  // or back ("axis: page coord -> value"): used to label the entry and the result in real units.
  const toValueOf = {};
  for (const [a, f] of Object.entries(D.formulas)) {
    if (a[0] !== "B") continue;
    const c = D.values["C" + a.slice(1)];
    if (typeof c === "string" && c.startsWith("axis: page coord -> value")) {
      const m = /\$B\$(\d+)/.exec(f); if (m) toValueOf[m[1]] = a.slice(1);
    }
  }
  function entryValue(inRow) {
    const c = D.values["C" + inRow];
    if (typeof c === "string" && c.startsWith("axis: value -> page")) {
      const m = /\$B\$(\d+)/.exec(D.formulas["B" + inRow] || ""); if (m) return engine.get("B" + m[1]);
    }
    return null;
  }
  // the workbook table behind a lookup row (for drawing along the guide lines)
  const tableCache = {};
  function tableData(r, name) {
    if (tableCache[name]) return tableCache[name];
    const cn = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
    const mm = /'(DB [^']+)'!\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+)/.exec(D.formulas["H" + r] || "");
    const e = /\(\$B\$(\d+)-\(?(-?[\d.]+)\)?\)\/([\d.]+)/.exec(D.formulas["E" + r] || "");
    if (!mm || !e) return null;
    const sh = D.db[mm[1]], c1 = cn(mm[2]), c2 = cn(mm[4]), hr = +mm[3];
    const hdr = sh[hr].slice(c1 - 1, c2);
    return (tableCache[name] = { hdr, row: (k) => (sh[hr + 1 + k] || []).slice(c1 - 1, c2), r0: +e[2], step: +e[3] });
  }

  // the condition value a lookup row uses: the first argument of its MATCH(...), evaluated
  function matchArg(f) {
    const i = (f || "").indexOf("MATCH(");
    if (i < 0) return null;
    let depth = 0, j = i + 6;
    for (; j < f.length; j++) {
      const ch = f[j];
      if (ch === "(") depth++; else if (ch === ")") depth--; else if (ch === "," && depth === 0) break;
    }
    try { const v = engine.evalExpr(f.slice(i + 6, j)); return typeof v === "number" ? v : null; } catch (e) { return null; }
  }

  function chartSteps(rows) {
    const byFig = new Map();
    for (const r of rows) {
      const t = tableOf(r); const g = t && CH.tables[t];
      if (!g || !CH.figures[g.fig]) continue;
      // the step's input: E = IF(OR(<in>="",...),"",(<in>-(r0))/step); <in> may be a Calc cell or an input
      const inExpr = (/IF\(OR\((.+?)="",/.exec(D.formulas["E" + r] || "") || [])[1] || "";
      const inRow = (/^\$B\$(\d+)$/.exec(inExpr) || [])[1] || null;
      let vin = null;
      try { vin = inExpr ? engine.evalExpr(inExpr) : null; } catch (e) { vin = null; }
      const vout = engine.get("B" + r);
      const vcol = matchArg(D.formulas["H" + r]);
      if (!byFig.has(g.fig)) byFig.set(g.fig, []);
      byFig.get(g.fig).push({ r, t, g, inRow, vin, vout, vcol });
    }
    // split each figure into separate reading paths (one per chain of steps)
    const out = new Map();
    for (const [fid, steps] of byFig) {
      const paths = [];
      for (const s of steps) {
        const cur = paths[paths.length - 1];
        if (cur && String(s.inRow) === String(cur[cur.length - 1].r)) cur.push(s); else paths.push([s]);
      }
      const seen = new Set(), uniq = [];
      for (const p of paths) { const k = p.map((s) => s.t + ":" + s.vin + ":" + s.vout + ":" + s.vcol).join("|"); if (!seen.has(k)) { seen.add(k); uniq.push(p); } }
      out.set(fid, uniq);
    }
    return out;
  }

  function paramText(g, v) {
    if (v === null || v === undefined || v === "") return "";
    if (g.paramMap) return g.paramMap[String(v)] || String(v);
    return (g.param || "{v}").replace("{v1000}", nfmt(+v * 1000, 0)).replace("{v}", nfmt(+v, 2));
  }

  // one reading path on figure F -> {pts, marks, entry, result, words, ok}
  function tracePath(F, steps) {
    const off = F.offset || [0, 0];
    const ax = (name, v) => F.axes[name].a + F.axes[name].b * v;
    const pg = (dir, v) => v - (dir === "x" ? off[0] : off[1]); // workbook page units -> picture
    const ok = steps.every((s) => typeof s.vin === "number" && typeof s.vout === "number");
    if (!ok) return { ok: false };
    const pts = [], marks = [], words = [];
    let entry = null;
    steps.forEach((s, i) => {
      const g = s.g, P = F.panels[g.panel];
      let a, b; // point where the step starts on its own grid, and where it ends
      const mid = [];
      if (g.kind === "guide") {
        const T = tableData(s.r, s.t);
        const h = g.flow === "h"; // horizontal flow: in/out are y, grid scale along x
        const cin = pg(h ? "y" : "x", s.vin), cout = pg(h ? "y" : "x", s.vout);
        const c = (v) => ax(g.col, v);
        a = h ? [c(g.base), cin] : [cin, c(g.base)];
        b = h ? [c(s.vcol), cout] : [cout, c(s.vcol)];
        if (T) { // follow the guide line through every grid column between baseline and value
          const f = (s.vin - T.r0) / T.step, k = Math.floor(f), w = f - k, r0 = T.row(k), r1 = T.row(k + 1);
          const lo = Math.min(g.base, s.vcol), hi = Math.max(g.base, s.vcol);
          const cols = T.hdr.map((v, j) => [v, j]).filter(([v]) => typeof v === "number" && v > lo && v < hi);
          cols.sort((p, q) => (s.vcol > g.base ? p[0] - q[0] : q[0] - p[0]));
          for (const [v, j] of cols) {
            if (typeof r0[j] !== "number" || typeof r1[j] !== "number") continue;
            const y = pg(h ? "y" : "x", r0[j] + w * (r1[j] - r0[j]));
            mid.push(h ? [c(v), y] : [y, c(v)]);
          }
        }
        if (i === 0) {
          const start = h ? [g.enter === "right" ? P[2] : P[0], cin] : [cin, g.enter === "top" ? P[1] : P[3]];
          pts.push(start); entry = { p: start, dir: h ? "h" : "v", v: entryValue(s.inRow) ?? s.vin, unit: F.entryUnit || "" };
        }
      } else {
        const cin = g.in.axis === "page" ? pg(g.in.dir, s.vin) : ax(g.in.axis, s.vin);
        const cout = g.out.axis === "page" ? pg(g.out.dir, s.vout) : ax(g.out.axis, s.vout);
        b = g.in.dir === "y" ? [cout, cin] : [cin, cout];
        if (i === 0) {
          const start = g.in.dir === "y" ? [g.enter === "right" ? P[2] : P[0], cin] : [cin, g.enter === "top" ? P[1] : P[3]];
          pts.push(start);
          const v = g.in.axis === "page" ? entryValue(s.inRow) : s.vin;
          entry = { p: start, dir: g.in.dir === "y" ? "h" : "v", v: v ?? s.vin, unit: g.in.axis === "page" ? (F.entryUnit || "") : F.axes[g.in.axis].unit };
        }
      }
      if (a) pts.push(a);
      pts.push(...mid, b);
      const pt = paramText(g, s.vcol);
      marks.push([b, pt]);
      if (pt) words.push(pt);
    });
    // leave the chart to read the result
    const last = steps[steps.length - 1], g = last.g, P = F.panels[g.panel], lp = pts[pts.length - 1];
    let horiz, exit = g.exit;
    if (g.kind === "guide") { horiz = g.flow === "h"; exit = exit || (horiz ? "right" : "bottom"); }
    else { horiz = g.out.dir === "y"; exit = exit || (horiz ? "right" : "bottom"); }
    const end = horiz ? [exit === "left" ? P[0] : P[2], lp[1]] : [lp[0], exit === "top" ? P[1] : P[3]];
    pts.push(end);
    let rv = null, ru = "";
    if (g.kind === "family" && g.out.axis !== "page") { rv = last.vout; ru = F.axes[g.out.axis].unit; }
    else if (toValueOf[last.r]) { rv = engine.get("B" + toValueOf[last.r]); ru = F.exitUnit || ""; }
    const res = typeof rv === "number" ? (nfmt(rv, rv < 20 ? 2 : 1) + " " + ru).trim() : "";
    if (entry && typeof entry.v === "number") words.unshift("enter " + (nfmt(entry.v, entry.v < 20 && entry.v % 1 ? 2 : 1) + " " + entry.unit).trim());
    if (res) words.push("read " + res);
    return { ok: true, pts, marks, entry, end, exit, horiz, res, words };
  }

  function drawFigure(fid, paths, hideOff) {
    const F = CH.figures[fid];
    const [bx0, by0, bx1, by1] = F.box, W = bx1 - bx0, H = by1 - by0;
    let svg = `<image href="${F.img}" x="${bx0}" y="${by0}" width="${W}" height="${H}"/>`;
    const txt = (x, y, s, anchor, cls) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor || "start"}" class="${cls || "lbl"}">${esc(s)}</text>`;
    const lines = []; let anyOk = false;
    for (const steps of paths) {
      const R = tracePath(F, steps);
      if (R.ok) anyOk = true;
      if (!R.ok) { lines.push('<span class="offc">Off chart: the inputs fall outside this figure.</span>'); continue; }
      svg += `<polyline class="path" points="${R.pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" marker-end="url(#arrow)"/>`;
      for (const [p, param] of R.marks) {
        svg += `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3"/>`;
        if (param) svg += txt(p[0] + 5, p[1] - 5, param, "start", "lbl small");
      }
      if (R.entry && R.words.length && R.words[0].startsWith("enter ")) {
        const lab = R.words[0].slice(6), e = R.entry.p;
        svg += R.entry.dir === "h" ? txt(e[0] + 4, e[1] - 4, lab) : txt(e[0] + 4, e[1] - 6, lab);
      }
      if (R.res) {
        const e = R.end, wpx = Math.max(52, R.res.length * 5.4 + 10);
        let x = R.horiz ? (R.exit === "left" ? e[0] + 3 : e[0] - wpx - 3) : e[0] - wpx / 2, y = R.horiz ? e[1] - 19 : (R.exit === "top" ? e[1] + 5 : e[1] - 19);
        svg += `<rect class="resbg" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${wpx.toFixed(1)}" height="14" rx="3"/>` + txt(x + wpx / 2, y + 10.4, R.res, "middle", "res");
      }
      lines.push(esc(R.words.join(" → ")));
    }
    // a chart that was only checked and did not apply (e.g. the 19,600 in-lb torque limit) is not shown
    if (!anyOk && hideOff) return "";
    return `<figure class="chart">
      <figcaption>${esc(F.title)}</figcaption>
      <div class="chart-scroll" title="Tap to enlarge"><svg viewBox="${bx0} ${by0} ${W} ${H}" role="img" aria-label="${esc(F.title)} with the reading path drawn">
        <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker></defs>
        ${svg}</svg></div>
      <div class="chart-words">${lines.join("<br>")}</div>
    </figure>`;
  }

  function openTrace(el) {
    const src = (el.dataset.src || "").split(",").filter(Boolean);
    const title = el.dataset.title || (el.querySelector(".lab") && el.querySelector(".lab").innerHTML) || el.dataset.fig || "";
    const vals = el.querySelectorAll(".val");
    const value = vals.length ? vals[0].innerHTML : "";
    let body = "";
    if (src.length) {
      const deps = engine.trace(src);
      const rows = new Set(), inp = new Set();
      for (const k of deps) {
        const m = /^(Calc|Inputs)!([A-Z]+)(\d+)$/.exec(k);
        if (!m) continue;
        if (m[1] === "Inputs") inp.add(m[2] + m[3]); else rows.add(+m[3]);
      }
      const steps = [...rows].sort((a, b) => a - b).filter((r) => {
        const lab = D.labels[r];
        if (!lab || NOISE.test(lab)) return false;
        const c = D.values["C" + r];
        return !(typeof c === "string" && c.startsWith("axis:")); // page-coordinate transfers between chart panels
      });
      const inpRows = [...inp].sort((a, b) => +a.slice(1) - +b.slice(1)).filter((a) => inputLabel[a]);
      const figs = chartSteps([...rows].sort((a, b) => a - b));
      if (figs.size) {
        const valueOk = !el.querySelector(".val .offc");
        body += `<h3>On the chart</h3>` + [...figs].map(([fid, st]) => drawFigure(fid, st, valueOk)).join("");
        if (src.includes("B34")) body += `<p class="hint">The card adds the gust increment (${fmtTrace(engine.get("B34"))} kt) to the charted speed.</p>`;
        body += `<details class="alldetails"><summary>All inputs and calculation steps</summary>`;
      } else {
        body += `<p class="hint">Chart drawing for this value isn't available yet; the calculation steps are listed below.</p><details class="alldetails" open><summary>All inputs and calculation steps</summary>`;
      }
      body += `<h3>Inputs used</h3><table class="tr">${inpRows.map((a) =>
        `<tr><td>${esc(inputLabel[a])}</td><td class="n">${inputs[a] === null || inputs[a] === undefined || inputs[a] === "" ? "<i>auto</i>" : esc(inputs[a])}</td></tr>`).join("")}</table>`;
      body += `<h3>Chart steps (${steps.length})</h3><table class="tr">${steps.map((r) => {
        const f = figOf(r);
        return `<tr${src.includes("B" + r) ? ' class="final"' : ""}><td>${esc(D.labels[r])}${f ? `<small>${esc(f)}</small>` : ""}</td><td class="n">${fmtTrace(engine.get("B" + r))}</td></tr>`;
      }).join("")}</table>`;
      body += `<p class="hint">Values in page units (e.g. “x (transfer)”, “y at baseline”) are positions on the chart used to pass from one panel to the next, as when you follow a line with a ruler. Steps come from the Calc sheet of C-130H_TOLD_Database.xlsx.</p></details>`;
    } else {
      body = `<p class="hint">This box is an input or is not computed by the workbook.</p>`;
    }
    sheet.querySelector(".sh-title").innerHTML = title;
    sheet.querySelector(".sh-val").innerHTML = value;
    sheet.querySelector(".sh-fig").textContent = el.dataset.fig || "";
    sheet.querySelector(".sh-body").innerHTML = body;
    sheet.hidden = false;
    document.body.classList.add("sheet-open");
    sheet.querySelector(".sh-panel").scrollTop = 0;
  }
  function closeTrace() { sheet.hidden = true; document.body.classList.remove("sheet-open"); }
  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".sh-close") || ev.target === sheet) return closeTrace();
    const cs = ev.target.closest(".chart-scroll");
    if (cs) { cs.classList.toggle("zoom"); return; }
    const c = ev.target.closest(".told .c[data-fig], .told .c[data-src]");
    if (c) openTrace(c);
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !sheet.hidden) closeTrace(); });

  // ---------- day / night ----------
  // auto = follow the device; day / night = forced. Stored per device.
  const THEME_KEY = "told.theme";
  const themeBtn = document.getElementById("btn-theme");
  const ICON = { auto: "◐", day: "☀", night: "☾" }, NAME = { auto: "Auto", day: "Day", night: "Night" };
  function applyTheme(mode) {
    if (mode === "day" || mode === "night") document.documentElement.dataset.theme = mode;
    else delete document.documentElement.dataset.theme;
    const dark = mode === "night" || (mode !== "day" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#16181c" : "#f2f3f5";
    themeBtn.innerHTML = `<span aria-hidden="true">${ICON[mode]}</span><span class="tlabel">${NAME[mode]}</span>`;
    themeBtn.setAttribute("aria-label", "Theme: " + NAME[mode] + " (tap to change)");
  }
  let theme = (() => { try { return localStorage.getItem(THEME_KEY) || "auto"; } catch (e) { return "auto"; } })();
  applyTheme(theme);
  themeBtn.addEventListener("click", () => {
    theme = theme === "auto" ? "day" : theme === "day" ? "night" : "auto";
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    applyTheme(theme);
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(theme));

  buildForm();
  // expose for testing
  window.__told = {
    compute, engine, inputs: () => inputs,
    // test hook: the chart drawings for the given source cells (used by the chart atlas check)
    charts(src) {
      const rows = new Set();
      for (const k of engine.trace(src)) { const m = /^Calc!B(\d+)$/.exec(k); if (m) rows.add(+m[1]); }
      return [...chartSteps([...rows].sort((a, b) => a - b))].map(([f, p]) => drawFigure(f, p, true)).join("");
    },
  };
})();
