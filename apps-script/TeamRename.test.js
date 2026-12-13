// renameTeam tests. Run: npm test
// A mocked spreadsheet with team tabs, Results rows and a Ladder checks that a
// rename reaches the tab, the stored setup, every Results row and the dropdowns.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = (() => {
  const ctx = { console };
  vm.createContext(ctx);
  for (const f of ["Code.gs", "Ladder.gs", "ExistingSheets.gs"]) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), ctx);
  return ctx;
})();

// Spreadsheet with tabs named in `tabs`, a config listing `teams`, Results rows [home, away]
function sheet({ teams, tabs = teams, results = [] }) {
  const cells = {};       // "tab|row|col" -> value
  const validations = []; // {tab, row, col, list}
  let ladderUpdates = 0;
  const mk = (name) => {
    const sh = {
      name,
      getName: () => sh.name,
      setName(n) { sh.name = n; return sh; },
      getLastRow: () => (sh.name === "📝 Results" ? 3 + results.length : 1),
      getMaxRows: () => 40,
      getRange(r, c, nr = 1, nc = 1) {
        const g = {
          getValue: () => cells[sh.name + "|" + r + "|" + c],
          setValue(v) { cells[sh.name + "|" + r + "|" + c] = v; return g; },
          getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cells[sh.name + "|" + (r + i) + "|" + (c + j)] ?? "")),
          setDataValidation(rule) { validations.push({ tab: sh.name, row: r, col: c, rows: nr, list: rule.list }); return g; },
        };
        return g;
      },
    };
    return sh;
  };
  const sheets = ["__config__", "📝 Results", "🏆 Ladder", ...tabs].map(mk);
  const cfg = { teams: teams.map((name) => ({ name, days: [] })) };
  cells["__config__|1|1"] = JSON.stringify(cfg);
  results.forEach(([h, a], i) => { cells["📝 Results|" + (4 + i) + "|3"] = h; cells["📝 Results|" + (4 + i) + "|5"] = a; });
  const ss = {
    getSheets: () => sheets,
    getSheetByName: (n) => sheets.find((s) => s.name === n) || null,
  };
  code.SpreadsheetApp = {
    flush() {},
    newDataValidation() {
      const b = { list: null };
      const p = { requireValueInList(l) { b.list = l; return p; }, setAllowInvalid: () => p, setHelpText: () => p, build: () => b };
      return p;
    },
  };
  code.updateLadder = () => { ladderUpdates++; };
  return {
    ss,
    tabNames: () => sheets.map((s) => s.name),
    teamNames: () => JSON.parse(cells["__config__|1|1"]).teams.map((t) => t.name),
    result: (i) => [cells["📝 Results|" + (4 + i) + "|3"], cells["📝 Results|" + (4 + i) + "|5"]],
    validations, ladderUpdates: () => ladderUpdates,
  };
}

test("rename updates the tab, the stored setup, every Results row, the dropdowns and the Ladder", () => {
  const t = sheet({ teams: ["Team A", "Team B", "Team C"],
    results: [["Team A", "Team B"], ["Team C", "Team A"], ["Team B", "Team C"]] });
  const r = code.renameTeamInSpreadsheet(t.ss, "Team A", "Sharks");
  assert.equal(r.resultsRenamed, 2);
  assert.ok(t.tabNames().includes("Sharks") && !t.tabNames().includes("Team A"));
  assert.deepEqual(t.teamNames(), ["Sharks", "Team B", "Team C"]);
  assert.deepEqual(t.result(0), ["Sharks", "Team B"]);
  assert.deepEqual(t.result(1), ["Team C", "Sharks"]);
  assert.deepEqual(t.result(2), ["Team B", "Team C"]);
  assert.equal(t.validations.length, 2);
  for (const v of t.validations) assert.deepEqual([...v.list], ["Sharks", "Team B", "Team C"]);
  assert.equal(t.ladderUpdates(), 1);
});

test("a tab already renamed by hand is picked up", () => {
  const t = sheet({ teams: ["Team A", "Team B"], tabs: ["Sharks", "Team B"], results: [["Team A", "Team B"]] });
  const r = code.renameTeamInSpreadsheet(t.ss, "Team A", "Sharks");
  assert.equal(r.tabWasRenamed, true);
  assert.deepEqual(t.teamNames(), ["Sharks", "Team B"]);
  assert.deepEqual(t.result(0), ["Sharks", "Team B"]);
});

test("extra spaces are tidied", () => {
  const t = sheet({ teams: ["Team A"] });
  code.renameTeamInSpreadsheet(t.ss, "Team A", "  Gold   Coast ");
  assert.deepEqual(t.teamNames(), ["Gold Coast"]);
});

test("refused: a name another team has (any case), tracker tab names, bad characters, unknown team", () => {
  const t = sheet({ teams: ["Team A", "Team B"] });
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team A", "team b"), /Another team/);
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team A", "🏆 Ladder"), /used by the tracker/);
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team A", "A/B"), /can't contain/);
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team X", "Sharks"), /no team called/);
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team A", ""), /Enter the new/);
  assert.deepEqual(t.teamNames(), ["Team A", "Team B"], "nothing changed");
});

test("refused when the tab is missing under both names", () => {
  const t = sheet({ teams: ["Team A", "Team B"], tabs: ["Something else", "Team B"] });
  assert.throws(() => code.renameTeamInSpreadsheet(t.ss, "Team A", "Sharks"), /tab is missing/);
  assert.deepEqual(t.teamNames(), ["Team A", "Team B"]);
});

test("changing only the capitals works", () => {
  const t = sheet({ teams: ["team a", "Team B"], results: [["team a", "Team B"]] });
  code.renameTeamInSpreadsheet(t.ss, "team a", "Team A");
  assert.deepEqual(t.teamNames(), ["Team A", "Team B"]);
  assert.deepEqual(t.result(0), ["Team A", "Team B"]);
});
