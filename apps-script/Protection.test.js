// Warning-only protection tests. Run: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = (() => {
  const ctx = { console };
  vm.createContext(ctx);
  for (const f of ["Code.gs", "Ladder.gs", "ExistingSheets.gs"]) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), ctx);
  ctx.SpreadsheetApp = { ProtectionType: { SHEET: "SHEET" }, flush() {} };
  return ctx;
})();

function sheet(existing = []) {
  const prots = existing.map((d) => prot(d));
  function prot(desc) {
    const p = { desc, warn: false, free: null,
      getDescription: () => p.desc, setDescription(d) { p.desc = d; return p; },
      setWarningOnly(w) { p.warn = w; return p; }, setUnprotectedRanges(r) { p.free = r; return p; } };
    return p;
  }
  return {
    prots,
    getProtections: () => prots,
    protect() { const p = prot(""); prots.push(p); return p; },
    getRange: (r, c, n, w) => ({ r, c, n, w }),
    getMaxRows: () => 30,
  };
}

test("team tab: names and every entry column are free, STATUS is protected (warning only)", () => {
  const cols = code.getGameColumns("AYC U18");
  const iStat = cols.findIndex((c) => c.key === "STATUS");
  const games = code.buildGameList([{ games: 2 }, { games: 1 }]);
  const sh = sheet();
  code.protectTeamSheet(sh, games, cols, 12);
  assert.equal(sh.prots.length, 1);
  const p = sh.prots[0];
  assert.equal(p.warn, true, "warning only, so ✅ Verified can still be typed");
  const free = new Set();
  for (const r of p.free) { assert.equal(r.r, 4); assert.equal(r.n, 12); for (let c = r.c; c < r.c + r.w; c++) free.add(c); }
  for (const c of [1, 2, 3]) assert.ok(free.has(c), "roster column " + c);
  games.forEach((g, gi) => cols.forEach((col, ci) => {
    const c = 3 + gi * cols.length + ci + 1;
    assert.equal(free.has(c), ci !== iStat, `${col.key} game ${gi + 1}`);
  }));
});

test("re-running updates the same protection instead of adding another", () => {
  const cols = code.getGameColumns("LL");
  const sh = sheet();
  code.protectTeamSheet(sh, code.buildGameList([{ games: 1 }]), cols, 5);
  code.protectTeamSheet(sh, code.buildGameList([{ games: 2 }]), cols, 6);
  assert.equal(sh.prots.length, 1);
  assert.equal(sh.prots[0].free[0].n, 6);
});

test("someone's own sheet protection is left alone", () => {
  const sh = sheet(["Coach's lock"]);
  assert.equal(code.protectTeamSheet(sh, code.buildGameList([{ games: 1 }]), code.getGameColumns("LL"), 5), null);
  assert.equal(sh.prots.length, 1);
  assert.equal(sh.prots[0].warn, false);
});

test("Results: Day to No Result free from row 4 down; Ladder and setup fully warned", () => {
  const tabs = { "__config__": sheet(), "🏆 Ladder": sheet(), "📝 Results": sheet() };
  code.protectTrackerTabs({ getSheetByName: (n) => tabs[n] || null });
  const res = tabs["📝 Results"].prots[0];
  assert.deepEqual({ ...res.free[0] }, { r: 4, c: 2, n: 27, w: 8 });
  assert.equal(tabs["🏆 Ladder"].prots[0].free.length, 0);
  assert.equal(tabs["__config__"].prots[0].warn, true);
});
