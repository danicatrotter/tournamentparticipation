// Test-only: a small Google Sheets formula evaluator, enough for the STATUS
// formulas and conditional-format rules that Code.gs generates (IF, AND, OR,
// ISBLANK, ISNUMBER, SEARCH, REGEXMATCH, LEFT, INT, ROUND, arithmetic, comparisons, &).
// Not part of the Apps Script project.

function tokenize(src) {
  const t = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < src.length) {
        if (src[j] === '"' && src[j + 1] === '"') { s += '"'; j += 2; continue; }
        if (src[j] === '"') break;
        s += src[j++];
      }
      t.push({ k: "str", v: s }); i = j + 1; continue;
    }
    const num = src.slice(i).match(/^\d+(\.\d+)?/);
    if (num) { t.push({ k: "num", v: Number(num[0]) }); i += num[0].length; continue; }
    const id = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (id) { t.push({ k: "id", v: id[0] }); i += id[0].length; continue; }
    const op = src.slice(i).match(/^(<=|>=|<>|[-+*/&=<>(),])/);
    if (op) { t.push({ k: "op", v: op[0] }); i += op[0].length; continue; }
    throw new Error("Unexpected character " + c + " in " + src);
  }
  return t;
}

const BLANK = null;
const num = (v) => (v === BLANK || v === "" ? 0 : typeof v === "boolean" ? (v ? 1 : 0) : Number(v));
const str = (v) => (v === BLANK ? "" : String(v));

function compare(a, b, op) {
  let x = a, y = b;
  if (x === BLANK) x = typeof y === "string" ? "" : 0;
  if (y === BLANK) y = typeof x === "string" ? "" : 0;
  if (typeof x === "string" && typeof y === "string") { x = x.toLowerCase(); y = y.toLowerCase(); }
  else if (typeof x === "string" || typeof y === "string") {
    // Sheets: any text is greater than any number
    const xs = typeof x === "string", ys = typeof y === "string";
    if (op === "=") return false;
    if (op === "<>") return true;
    x = xs ? 1 : 0; y = ys ? 1 : 0;
  }
  switch (op) {
    case "=": return x === y; case "<>": return x !== y;
    case "<": return x < y; case ">": return x > y;
    case "<=": return x <= y; case ">=": return x >= y;
  }
  throw new Error("op " + op);
}

const FN = {
  IF: (a) => (a[0]() ? a[1]() : a.length > 2 ? a[2]() : false),
  AND: (a) => a.every((f) => !!f()),
  OR: (a) => a.some((f) => !!f()),
  NOT: (a) => !a[0](),
  ISBLANK: (a) => { const v = a[0](); return v === BLANK || v === ""; },
  ISNUMBER: (a) => typeof a[0]() === "number",
  SEARCH: (a) => { const i = str(a[1]()).toLowerCase().indexOf(str(a[0]()).toLowerCase()); return i < 0 ? "#VALUE!" : i + 1; },
  LEFT: (a) => str(a[0]()).slice(0, a.length > 1 ? num(a[1]()) : 1),
  INT: (a) => Math.floor(num(a[0]())),
  ROUND: (a) => { const p = Math.pow(10, a.length > 1 ? num(a[1]()) : 0); return Math.round(num(a[0]()) * p) / p; },
  UPPER: (a) => str(a[0]()).toUpperCase(),
  REGEXMATCH: (a) => new RegExp(str(a[1]())).test(str(a[0]())),
};

// Parse once, evaluate with cell(ref) -> value. Returns a function.
function compile(formula) {
  const t = tokenize(formula.replace(/^=/, ""));
  let p = 0;
  const peek = () => t[p], next = () => t[p++];
  const expect = (v) => { const x = next(); if (!x || x.v !== v) throw new Error("Expected " + v + " in " + formula); };

  function primary() {
    const x = next();
    if (!x) throw new Error("Unexpected end: " + formula);
    if (x.k === "num" || x.k === "str") return () => x.v;
    if (x.k === "op" && x.v === "(") { const e = expr(); expect(")"); return e; }
    if (x.k === "op" && x.v === "-") { const e = primary(); return (c) => -num(e(c)); }
    if (x.k === "id") {
      if (peek() && peek().v === "(") {
        next();
        const args = [];
        if (peek().v !== ")") { do { args.push(expr()); } while (peek().v === "," && next()); }
        expect(")");
        const fn = FN[x.v.toUpperCase()];
        if (!fn) throw new Error("Unknown function " + x.v);
        return (c) => fn(args.map((a) => () => a(c)));
      }
      if (/^TRUE$/i.test(x.v)) return () => true;
      if (/^FALSE$/i.test(x.v)) return () => false;
      return (c) => c(x.v.toUpperCase());
    }
    throw new Error("Unexpected " + x.v + " in " + formula);
  }
  function term() {
    let l = primary();
    while (peek() && (peek().v === "*" || peek().v === "/")) {
      const op = next().v, r = primary(), L = l;
      l = op === "*" ? (c) => num(L(c)) * num(r(c)) : (c) => num(L(c)) / num(r(c));
    }
    return l;
  }
  function additive() {
    let l = term();
    while (peek() && (peek().v === "+" || peek().v === "-")) {
      const op = next().v, r = term(), L = l;
      l = op === "+" ? (c) => num(L(c)) + num(r(c)) : (c) => num(L(c)) - num(r(c));
    }
    return l;
  }
  function concat() {
    let l = additive();
    while (peek() && peek().v === "&") { next(); const r = additive(), L = l; l = (c) => str(L(c)) + str(r(c)); }
    return l;
  }
  function expr() {
    const l = concat();
    const x = peek();
    if (x && x.k === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(x.v)) {
      next(); const r = concat();
      return (c) => compare(l(c), r(c), x.v);
    }
    return l;
  }
  const e = expr();
  if (p !== t.length) throw new Error("Trailing tokens in " + formula);
  return e;
}

// Move every relative reference in a conditional-format formula by dRows
// (a rule written for its anchor row, applied to a later row).
function shiftRows(formula, dRows) {
  return formula.replace(/("[^"]*")|\b([A-Z]{1,3})(\d+)\b/g, (m, s, col, row) => (s ? s : col + (Number(row) + dRows)));
}

module.exports = { compile, shiftRows, BLANK };
