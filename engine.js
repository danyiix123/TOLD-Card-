// Excel formula engine for the C-130H TOLD workbook (C-130H_TOLD_Database.xlsx).
//
// The app does not re-implement any chart: it evaluates the workbook's own Calc-sheet
// formulas, cell for cell, with Excel semantics (blank cells, "" results, text/number
// comparison order, MATCH approximate lookup, IFERROR ...). Data comes from the bundle
// written by tools/export_workbook.py.
//
// Works in the browser (window.ToldEngine) and in Node (module.exports).
(function (root) {
  "use strict";

  // ---------- values ----------
  class XErr { constructor(code) { this.code = code; } toString() { return this.code; } }
  const E = { NA: new XErr("#N/A"), VALUE: new XErr("#VALUE!"), DIV0: new XErr("#DIV/0!"), REF: new XErr("#REF!"), NUM: new XErr("#NUM!"), NAME: new XErr("#NAME?") };
  const isErr = (v) => v instanceof XErr;
  const BLANK = null; // an empty cell

  // ---------- addresses ----------
  function colNum(s) { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
  function colStr(n) { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function splitAddr(a) { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(a); if (!m) throw new Error("bad address " + a); return { c: colNum(m[1]), r: +m[2] }; }

  // ---------- tokenizer ----------
  function tokenize(src) {
    const s = src.charAt(0) === "=" ? src.slice(1) : src;
    const t = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === " ") { i++; continue; }
      if (ch === '"') {
        let j = i + 1, str = "";
        for (;;) { if (j >= s.length) throw new Error("unterminated string"); if (s[j] === '"') { if (s[j + 1] === '"') { str += '"'; j += 2; continue; } break; } str += s[j++]; }
        t.push({ k: "str", v: str }); i = j + 1; continue;
      }
      if (ch === "'") {
        let j = i + 1, name = "";
        while (s[j] !== "'") name += s[j++];
        if (s[j + 1] !== "!") throw new Error("bad sheet ref in " + src);
        t.push({ k: "sheet", v: name }); i = j + 2; continue;
      }
      const rest = s.slice(i);
      let m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest);
      if (m && !/[A-Za-z]/.test(rest.charAt(m[0].length))) { t.push({ k: "num", v: parseFloat(m[0]) }); i += m[0].length; continue; }
      m = /^\$?[A-Za-z_][A-Za-z0-9_.]*\$?\d*/.exec(rest);
      if (m) {
        const w = m[0]; i += w.length;
        if (s[i] === "!") { t.push({ k: "sheet", v: w }); i++; continue; }
        if (s[i] === "(") { t.push({ k: "fn", v: w.toUpperCase() }); i++; continue; }
        const up = w.toUpperCase();
        if (up === "TRUE" || up === "FALSE") { t.push({ k: "bool", v: up === "TRUE" }); continue; }
        if (/^\$?[A-Z]{1,3}\$?\d+$/.test(up)) { t.push({ k: "ref", v: up.replace(/\$/g, "") }); continue; }
        throw new Error("unknown identifier " + w + " in " + src);
      }
      const two = s.slice(i, i + 2);
      if (two === "<=" || two === ">=" || two === "<>") { t.push({ k: "op", v: two }); i += 2; continue; }
      if ("+-*/^&=<>".includes(ch)) { t.push({ k: "op", v: ch }); i++; continue; }
      if ("(),:".includes(ch)) { t.push({ k: ch }); i++; continue; }
      throw new Error("bad char '" + ch + "' in " + src);
    }
    return t;
  }

  // ---------- parser ----------
  const PREC = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
  function parse(src, homeSheet) {
    const t = tokenize(src); let p = 0;
    const peek = () => t[p];
    const next = () => t[p++];
    const expect = (k) => { const tk = next(); if (!tk || tk.k !== k) throw new Error("expected " + k + " in " + src); };
    function refNode(sheet, a) {
      if (peek() && peek().k === ":") {
        next(); const b = next(); if (!b || b.k !== "ref") throw new Error("bad range in " + src);
        const A = splitAddr(a), B = splitAddr(b.v);
        return { n: "range", sheet, r1: Math.min(A.r, B.r), c1: Math.min(A.c, B.c), r2: Math.max(A.r, B.r), c2: Math.max(A.c, B.c) };
      }
      const A = splitAddr(a);
      return { n: "ref", sheet, r: A.r, c: A.c };
    }
    function primary() {
      const tk = next();
      if (!tk) throw new Error("unexpected end in " + src);
      switch (tk.k) {
        case "num": case "str": case "bool": return { n: "lit", v: tk.v };
        case "op":
          if (tk.v === "-" || tk.v === "+") { const e = primary(); return tk.v === "-" ? { n: "neg", e } : { n: "pos", e }; } // unary binds tighter than ^ in Excel
          break;
        case "(": { const e = binary(0); expect(")"); return e; }
        case "sheet": { const r = next(); if (!r || r.k !== "ref") throw new Error("bad sheet ref in " + src); return refNode(tk.v, r.v); }
        case "ref": return refNode(homeSheet, tk.v);
        case "fn": {
          const args = [];
          if (peek() && peek().k === ")") { next(); return { n: "fn", f: tk.v, args }; }
          for (;;) { args.push(binary(0)); const s = next(); if (s.k === ")") break; if (s.k !== ",") throw new Error("expected , in " + src); }
          return { n: "fn", f: tk.v, args };
        }
      }
      throw new Error("unexpected token " + JSON.stringify(tk) + " in " + src);
    }
    // precedence climbing, all binary operators left-associative (as in Excel)
    function binary(minPrec) {
      let left = primary();
      for (;;) {
        const tk = peek();
        if (!tk || tk.k !== "op" || PREC[tk.v] === undefined || PREC[tk.v] < minPrec) break;
        const op = next().v;
        const right = binary(PREC[op] + 1);
        left = { n: "bin", op, a: left, b: right };
      }
      return left;
    }
    const ast = binary(0);
    if (p !== t.length) throw new Error("trailing tokens in " + src);
    return ast;
  }

  // ---------- coercion / comparison (Excel rules) ----------
  function toNum(v) {
    if (isErr(v)) return v;
    if (v === BLANK) return 0;
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "string") { if (v.trim() === "") return E.VALUE; const x = Number(v); return isNaN(x) ? E.VALUE : x; }
    return E.VALUE;
  }
  function toBool(v) {
    if (isErr(v)) return v;
    if (v === BLANK) return false;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") { const u = v.toUpperCase(); if (u === "TRUE") return true; if (u === "FALSE") return false; return E.VALUE; }
    return E.VALUE;
  }
  function toStr(v) {
    if (v === BLANK) return "";
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v === "number") return String(+v.toPrecision(15));
    return String(v);
  }
  const typeRank = (v) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  function compare(a, b) { // returns -1/0/1, Excel ordering: numbers < text < booleans; blank adapts
    if (a === BLANK && b === BLANK) return 0;
    if (a === BLANK) a = typeof b === "number" ? 0 : typeof b === "string" ? "" : false;
    if (b === BLANK) b = typeof a === "number" ? 0 : typeof a === "string" ? "" : false;
    const ta = typeRank(a), tb = typeRank(b);
    if (ta !== tb) return ta < tb ? -1 : 1;
    if (ta === 1) { a = a.toLowerCase(); b = b.toLowerCase(); }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function roundHalfAway(x, d) { const f = Math.pow(10, d); const y = Math.abs(x) * f; let r = Math.round(y); if (Math.abs(y - Math.trunc(y) - 0.5) < 1e-9) r = Math.trunc(y) + 1; return Math.sign(x) * r / f; }

  // ---------- engine ----------
  function createEngine(bundle) {
    const parsed = new Map();
    for (const [addr, f] of Object.entries(bundle.formulas)) parsed.set(addr, parse(f, "Calc"));
    const calcValues = bundle.values || {};
    const fleet = bundle.fleet || {};
    const db = bundle.db;

    let inputs = {}; let memo = new Map(); let busy = new Set();
    // dependency edges actually used in this run (IF only follows the branch taken)
    let edges = new Map(); const stack = [];
    function note(ref) {
      if (!stack.length) return;
      const top = stack[stack.length - 1];
      let s = edges.get(top); if (!s) edges.set(top, (s = new Set()));
      s.add(ref);
    }

    function cellValue(sheet, r, c) {
      if (sheet === "Calc") {
        const a = colStr(c) + r;
        note("Calc!" + a);
        if (memo.has(a)) return memo.get(a);
        const ast = parsed.get(a);
        if (!ast) { const v = calcValues[a]; return v === undefined ? BLANK : v; }
        if (busy.has(a)) throw new Error("circular reference at Calc!" + a);
        busy.add(a); stack.push("Calc!" + a);
        let v;
        try { v = evalNode(ast); } finally { stack.pop(); busy.delete(a); }
        if (v && v.n === "rangeval") v = rangeTopLeft(v);
        if (typeof v === "number" && !isFinite(v)) v = E.NUM;
        memo.set(a, v); return v;
      }
      if (sheet === "Inputs") { note("Inputs!" + colStr(c) + r); const v = inputs[colStr(c) + r]; return v === undefined || v === "" ? BLANK : v; }
      if (sheet === "Fleet") { const v = fleet[colStr(c) + r]; return v === undefined ? BLANK : v; }
      const s = db[sheet];
      if (!s) throw new Error("sheet not in bundle: " + sheet);
      const row = s[r];
      if (row === undefined) throw new Error("row not exported: " + sheet + "!" + r);
      const v = row[c - 1];
      return v === undefined ? BLANK : v;
    }
    function rangeTopLeft(rv) { return cellValue(rv.sheet, rv.r1, rv.c1); }
    function deref(v) { return v && v.n === "rangeval" ? (v.r1 === v.r2 && v.c1 === v.c2 ? rangeTopLeft(v) : E.VALUE) : v; }

    function evalNode(node) {
      switch (node.n) {
        case "lit": return node.v;
        case "ref": return cellValue(node.sheet, node.r, node.c);
        case "range": return { n: "rangeval", sheet: node.sheet, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 };
        case "neg": { const x = toNum(deref(evalNode(node.e))); return isErr(x) ? x : -x; }
        case "pos": return deref(evalNode(node.e));
        case "bin": return evalBin(node);
        case "fn": return evalFn(node);
      }
      throw new Error("bad node");
    }
    function evalBin(node) {
      const a = deref(evalNode(node.a)), b = deref(evalNode(node.b));
      if (isErr(a)) return a; if (isErr(b)) return b;
      const op = node.op;
      if (op === "&") return toStr(a) + toStr(b);
      if (op === "=" || op === "<>" || op === "<" || op === ">" || op === "<=" || op === ">=") {
        const c = compare(a, b);
        return op === "=" ? c === 0 : op === "<>" ? c !== 0 : op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
      }
      const x = toNum(a), y = toNum(b);
      if (isErr(x)) return x; if (isErr(y)) return y;
      switch (op) {
        case "+": return x + y; case "-": return x - y; case "*": return x * y;
        case "/": return y === 0 ? E.DIV0 : x / y;
        case "^": return Math.pow(x, y);
      }
      throw new Error("bad op " + op);
    }
    // numeric values of an argument for MIN/MAX/... : references skip text/blank/bool
    function collectNums(argNode, out) {
      const v = evalNode(argNode);
      if (v && v.n === "rangeval") {
        for (let r = v.r1; r <= v.r2; r++) for (let c = v.c1; c <= v.c2; c++) {
          const x = cellValue(v.sheet, r, c); if (isErr(x)) return x; if (typeof x === "number") out.push(x);
        }
        return null;
      }
      if (argNode.n === "ref") { if (isErr(v)) return v; if (typeof v === "number") out.push(v); return null; }
      const x = toNum(v); if (isErr(x)) return x; out.push(x); return null;
    }
    function collectBools(argNode, out) {
      const v = evalNode(argNode);
      if (v && v.n === "rangeval") {
        for (let r = v.r1; r <= v.r2; r++) for (let c = v.c1; c <= v.c2; c++) {
          const x = cellValue(v.sheet, r, c); if (isErr(x)) return x; if (typeof x === "number" || typeof x === "boolean") out.push(toBool(x));
        }
        return null;
      }
      if (argNode.n === "ref") { if (isErr(v)) return v; if (typeof v === "number" || typeof v === "boolean") out.push(toBool(v)); return null; }
      const b = toBool(v); if (isErr(b)) return b; out.push(b); return null;
    }
    function num(node) { return toNum(deref(evalNode(node))); }

    function evalFn(node) {
      const A = node.args, f = node.f;
      switch (f) {
        case "IF": {
          const c = toBool(deref(evalNode(A[0]))); if (isErr(c)) return c;
          if (c) return A.length > 1 ? deref(evalNode(A[1])) : true;
          return A.length > 2 ? deref(evalNode(A[2])) : false;
        }
        case "IFERROR": { const v = deref(evalNode(A[0])); return isErr(v) ? deref(evalNode(A[1])) : v; }
        case "ISNUMBER": { const v = deref(evalNode(A[0])); return typeof v === "number"; }
        case "OR": case "AND": {
          const out = []; for (const a of A) { const e = collectBools(a, out); if (e) return e; }
          if (!out.length) return E.VALUE;
          return f === "OR" ? out.some(Boolean) : out.every(Boolean);
        }
        case "MIN": case "MAX": {
          const out = []; for (const a of A) { const e = collectNums(a, out); if (e) return e; }
          if (!out.length) return 0;
          return f === "MIN" ? Math.min(...out) : Math.max(...out);
        }
        case "INT": { const x = num(A[0]); return isErr(x) ? x : Math.floor(x); }
        case "ABS": { const x = num(A[0]); return isErr(x) ? x : Math.abs(x); }
        case "SQRT": { const x = num(A[0]); return isErr(x) ? x : x < 0 ? E.NUM : Math.sqrt(x); }
        case "COS": { const x = num(A[0]); return isErr(x) ? x : Math.cos(x); }
        case "SIN": { const x = num(A[0]); return isErr(x) ? x : Math.sin(x); }
        case "RADIANS": { const x = num(A[0]); return isErr(x) ? x : x * Math.PI / 180; }
        case "ROUND": { const x = num(A[0]), d = num(A[1]); if (isErr(x)) return x; if (isErr(d)) return d; return roundHalfAway(x, Math.trunc(d)); }
        case "FLOOR": {
          const x = num(A[0]), s = num(A[1]); if (isErr(x)) return x; if (isErr(s)) return s;
          if (s === 0) return 0; if (x > 0 && s < 0) return E.NUM;
          return Math.floor(x / s + 1e-12) * s;
        }
        case "INDEX": {
          const rv = evalNode(A[0]); if (!rv || rv.n !== "rangeval") return E.VALUE;
          const nr = rv.r2 - rv.r1 + 1, nc = rv.c2 - rv.c1 + 1;
          let ri, ci;
          if (A.length === 2) {
            const k = num(A[1]); if (isErr(k)) return k;
            if (nr === 1) { ri = 1; ci = Math.trunc(k); } else if (nc === 1) { ri = Math.trunc(k); ci = 1; } else return E.REF;
          } else {
            ri = num(A[1]); ci = num(A[2]); if (isErr(ri)) return ri; if (isErr(ci)) return ci;
            ri = Math.trunc(ri); ci = Math.trunc(ci);
            if (ri === 0 || ci === 0) return E.VALUE; // whole row/column not used by this workbook
          }
          if (ri < 1 || ci < 1 || ri > nr || ci > nc) return E.REF;
          return cellValue(rv.sheet, rv.r1 + ri - 1, rv.c1 + ci - 1);
        }
        case "MATCH": {
          const x = deref(evalNode(A[0])); if (isErr(x)) return x;
          const rv = evalNode(A[1]); if (!rv || rv.n !== "rangeval") return E.NA;
          const type = A.length > 2 ? num(A[2]) : 1; if (isErr(type)) return type;
          const list = [];
          for (let r = rv.r1; r <= rv.r2; r++) for (let c = rv.c1; c <= rv.c2; c++) list.push(cellValue(rv.sheet, r, c));
          if (type === 0) {
            for (let i = 0; i < list.length; i++) if (list[i] !== BLANK && typeof list[i] === typeof x && compare(list[i], x) === 0) return i + 1;
            return E.NA;
          }
          // approximate match on ascending data (all lookup rows of this workbook are ascending; checked by the test)
          let best = -1;
          for (let i = 0; i < list.length; i++) {
            const v = list[i];
            if (v === BLANK || typeof v !== typeof x) continue;
            const c = compare(v, x);
            if (type > 0 ? c <= 0 : c >= 0) best = i; else break;
          }
          return best < 0 ? E.NA : best + 1;
        }
      }
      throw new Error("function not supported: " + f);
    }

    return {
      // inputs: { C5: "Z21015", C7: 20, ... } (Inputs sheet column C addresses)
      run(inp) { inputs = inp || {}; memo = new Map(); busy = new Set(); edges = new Map(); return this; },
      get(addr) { const { r, c } = splitAddr(addr); return cellValue("Calc", r, c); },
      // evaluate a formula expression in the Calc sheet's context (last run's inputs)
      evalExpr(src) { const v = evalNode(parse(src, "Calc")); return v && v.n === "rangeval" ? rangeTopLeft(v) : v; },
      // every Calc / Inputs cell that the given Calc cells depended on in the last run
      trace(addrs) {
        const seen = new Set(), out = [];
        const todo = addrs.map((a) => "Calc!" + a);
        for (const a of addrs) this.get(a); // make sure they are evaluated
        while (todo.length) {
          const k = todo.pop(); if (seen.has(k)) continue; seen.add(k); out.push(k);
          const s = edges.get(k); if (s) for (const d of s) if (!seen.has(d)) todo.push(d);
        }
        return out;
      },
      formulaCount: parsed.size,
      isErr,
    };
  }

  const api = { createEngine, parse, XErr };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ToldEngine = api;
})(typeof self !== "undefined" ? self : this);
