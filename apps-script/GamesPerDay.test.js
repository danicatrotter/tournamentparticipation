// setGamesPerDay tests. Run: npm test
// A simulated team tab is rebuilt for new games per day; every entry must land
// in the same day and game, and the STATUS formulas must point at the new columns.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { compile } = require("./test/formulaEval.js");

const code = (() => {
  const ctx = { console };
  vm.createContext(ctx);
  for (const f of ["Code.gs", "Ladder.gs", "ExistingSheets.gs"]) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), ctx);
  return ctx;
})();

function colLetter(n) { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

// Simulated sheet: cells hold a value or "=formula"; notes on column A
function fakeSheet() {
  const cells = {}, notes = {};
  let maxCols = 40;
  const key = (r, c) => colLetter(c) + r;
  const chain = (target) => new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => chain(t)) });
  const sh = chain({
    getMaxColumns: () => maxCols, getMaxRows: () => 100,
    insertColumnsAfter(a, n) { maxCols += n; return sh; },
    getLastRow() { let m = 0; for (const k in cells) if (cells[k] !== "" && cells[k] != null) m = Math.max(m, Number(k.match(/\d+/)[0])); return m; },
    clearContents() { for (const k in cells) delete cells[k]; return sh; },
    getRange(r, c, nr = 1, nc = 1) {
      const each = (fn) => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(fn(r + i, c + j, i, j)); out.push(row); } return out; };
      return chain({
        getValues: () => each((R, C) => { const v = cells[key(R, C)]; return typeof v === "string" && v.startsWith("=") ? "(calc)" : v ?? ""; }),
        getDisplayValues: () => each((R, C) => String(cells[key(R, C)] ?? "")),
        getFormulas: () => each((R, C) => { const v = cells[key(R, C)]; return typeof v === "string" && v.startsWith("=") ? v : ""; }),
        setValues(vs) { each((R, C, i, j) => { cells[key(R, C)] = vs[i][j]; }); return this; },
        setValue(v) { cells[key(r, c)] = v; return this; },
        setFormula(f) { cells[key(r, c)] = f; return this; },
        getNote: () => notes[r] || "",
        getNotes: () => each((R) => notes[R] || ""),
        setNote(n) { notes[r] = n; return this; },
        setNotes(ns) { each((R, C, i) => { notes[R] = ns[i][0]; }); return this; },
      });
    },
  });
  return { sh, cells, notes };
}

code.SpreadsheetApp = new Proxy({}, { get: (t, k) => (k === "BorderStyle" ? {} : () => new Proxy({}, { get: (tt, kk) => (kk === "build" ? () => ({}) : function () { return this; }) })) });
code.SpreadsheetApp.flush = () => {};

const CFG = { division: "AYC U18", tournamentName: "Test", startDate: "2026-12-11", qldNorms: false };
const cols = code.getGameColumns(CFG.division);
const G = cols.length, idx = (k) => cols.findIndex((c) => c.key === k);
const cell = (days, day, game, k, row = 4) => {
  const gi = code.buildGameList(days).findIndex((g) => g.dayIdx === day - 1 && g.gameNum === game);
  return colLetter(3 + gi * G + idx(k) + 1) + row;
};

function buildTab(days, players) {
  const f = fakeSheet();
  code.buildTeamSheet(f.sh, { players }, code.buildGameList(days), cols, CFG.tournamentName, CFG.startDate, CFG.division, false, null);
  return f;
}
const status = (f, ref) => {
  const v = f.cells[ref];
  if (typeof v !== "string" || !v.startsWith("=")) return v ?? "";
  const look = (r) => { const x = f.cells[r]; return x === undefined || x === "" ? null : x; };
  return compile(v.slice(1))(look) ?? "";
};

test("plan: adding a 2nd game on day 2 moves later days along", () => {
  const p = code.planGameChange([{ games: 1 }, { games: 1 }, { games: 1 }], [{ games: 1 }, { games: 2 }, { games: 1 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.moves.map((m) => [m.from, m.to]))), [[0, 0], [1, 1], [2, 3]]);
  assert.deepEqual([...p.dropped], []);
});
test("plan: removing a game lists it as dropped", () => {
  const p = code.planGameChange([{ games: 2 }, { games: 1 }], [{ games: 1 }, { games: 1 }]);
  assert.deepEqual([...p.dropped], [1]);
});

test("rebuild: entries keep their day and game, STATUS follows the new columns", () => {
  const oldDays = [{ label: "Fri", games: 1 }, { label: "Sat", games: 1 }, { label: "Sun", games: 1 }];
  const newDays = [{ label: "Fri", games: 2 }, { label: "Sat", games: 2 }, { label: "Sun", games: 1 }];
  const f = buildTab(oldDays, [{ surname: "Smith", firstName: "Jo", number: "7", dob: "2009-06-01" }, { surname: "Lee", firstName: "Al", number: "9", dob: "" }]);
  f.cells[cell(oldDays, 1, 1, "Start")] = 40; f.cells[cell(oldDays, 1, 1, "P")] = 44;
  f.cells[cell(oldDays, 3, 1, "C", 5)] = 3;
  f.cells[cell(oldDays, 2, 1, "STATUS", 5)] = "✅ Verified";
  f.notes[4] = "DOB:2009-06-01 (checked)";

  code.rebuildTeamGames(f.sh, {}, oldDays, newDays, CFG);

  assert.equal(f.cells["A4"], "Smith"); assert.equal(f.cells["A5"], "Lee");
  assert.equal(f.notes[4], "DOB:2009-06-01 (checked)", "note kept exactly");
  assert.equal(f.cells[cell(newDays, 1, 1, "Start")], 40);
  assert.equal(f.cells[cell(newDays, 1, 1, "P")], 44);
  assert.equal(f.cells[cell(newDays, 3, 1, "C", 5)], 3, "Sunday catching moved to Sunday");
  assert.equal(f.cells[cell(newDays, 2, 1, "STATUS", 5)], "✅ Verified");
  assert.equal(status(f, cell(newDays, 1, 1, "STATUS")), "1 Day");
  assert.equal(status(f, cell(newDays, 1, 2, "STATUS")), "⛔ No pitch or catch", "new game 2 knows about game 1");
  assert.match(status(f, cell(newDays, 2, 1, "STATUS")), /^⛔ Rest/, "Saturday rest after Moderate");
  assert.equal(status(f, cell(newDays, 3, 1, "STATUS")), "");
});

test("rebuild refuses to drop a game that has entries, and changes nothing", () => {
  const oldDays = [{ label: "Fri", games: 2 }, { label: "Sat", games: 1 }];
  const f = buildTab(oldDays, [{ surname: "Smith", firstName: "Jo", number: "7", dob: "" }]);
  f.cells[cell(oldDays, 1, 2, "Start")] = 12;
  const before = JSON.stringify(f.cells);
  assert.throws(() => code.rebuildTeamGames(f.sh, { name: "Sharks" }, oldDays, [{ label: "Fri", games: 1 }, { label: "Sat", games: 1 }], CFG), /Fri game 2 already has entries/);
  assert.equal(JSON.stringify(f.cells), before);
});

test("Results tab gets extra numbered rows when the schedule adds games", () => {
  const cells = {};
  let maxRows = 13;
  for (let r = 4; r <= 13; r++) { cells[r + "|1"] = r - 3; cells[r + "|10"] = "=CHECK(" + r + ")"; }
  cells["4|3"] = "Sharks"; cells["4|5"] = "Bears";
  const rs = {
    getLastRow: () => Math.max(...Object.keys(cells).map((k) => Number(k.split("|")[0]))),
    getMaxRows: () => maxRows,
    insertRowsAfter(a, n) { maxRows += n; },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cells[(r + i) + "|" + (c + j)] ?? "")),
        copyTo(dst) { for (let j = 0; j < nc; j++) { const v = cells[r + "|" + (c + j)]; cells[dst.r + "|" + (c + j)] = typeof v === "string" ? v.replace(String(r), String(dst.r)) : v; } },
        clearContent() { for (let j = 0; j < nc; j++) delete cells[r + "|" + (c + j)]; },
        setValue(v) { cells[r + "|" + c] = v; },
        r,
      };
    },
  };
  const ss = { getSheetByName: (n) => (n === "📝 Results" ? rs : null) };
  assert.equal(code.ensureResultRows(ss, 14), 4);
  assert.equal(cells["17|1"], 14);
  assert.equal(cells["17|10"], "=CHECK(17)");
  assert.equal(cells["17|9"], false);
  assert.equal(cells["4|3"], "Sharks", "existing results untouched");
  assert.equal(code.ensureResultRows(ss, 12), 0, "enough rows already");
});
