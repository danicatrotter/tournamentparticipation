// Pitching / catching rule tests. Run: npm test
//
// Builds a team tab with the real Code.gs (mocked SpreadsheetApp), then
// evaluates the generated STATUS formulas and catching (C) colour rules with
// test/formulaEval.js for realistic pitching histories. Each test names the
// rule it checks:
//   BA  = Australian Championships Technical Norms V4.1 (Sept 2025)
//   BQ  = BQ Tournament Technical Norms Women's (Nov 2025, v12)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { compile, shiftRows } = require("./test/formulaEval.js");

const FIRST_ROW = 4, ROSTER_COLS = 3;
const START_DATE = "2026-12-11";

function loadCode() {
  const ctx = { console };
  vm.createContext(ctx);
  for (const f of ["Code.gs", "Ladder.gs"]) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), ctx);
  return ctx;
}
const code = loadCode();

function colLetter(n) { let s = ""; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

// One player on a team tab. gamesPerDay: e.g. [1,2,1,1]. dob "" = no date of birth.
function team({ division, qld = false, womensDiv = null, dob = "", gamesPerDay = [1, 1, 1, 1, 1] }) {
  const formulas = {}, rules = [];
  const note = dob ? "DOB:" + dob : "";
  const range = (r, c, n = 1, w = 1) => {
    const o = {
      r, c, n, w,
      setFormula(f) { formulas[colLetter(c) + r] = f; return o; },
      setValue(v) { formulas[colLetter(c) + r] = v === "" ? null : "=" + JSON.stringify(v); return o; },
      getNote: () => (r === FIRST_ROW ? note : ""),
      getNotes: () => Array.from({ length: n }, (_, i) => [r + i === FIRST_ROW ? note : ""]),
      setHorizontalAlignment: () => o, setVerticalAlignment: () => o,
    };
    return o;
  };
  const builder = () => {
    const b = { when: null, bg: null, ranges: [] };
    const p = new Proxy(b, { get(t, k) {
      if (k === "build") return () => b;
      if (k === "whenFormulaSatisfied") return (f) => { b.when = { f }; return p; };
      if (k === "whenTextStartsWith") return (x) => { b.when = { starts: x }; return p; };
      if (k === "whenTextEqualTo") return (x) => { b.when = { eq: x }; return p; };
      if (k === "whenTextContains") return (x) => { b.when = { has: x }; return p; };
      if (k === "setBackground") return (x) => { b.bg = x; return p; };
      if (k === "setRanges") return (x) => { b.ranges = x; return p; };
      return () => p;
    } });
    return p;
  };
  const sh = { getRange: range, setConditionalFormatRules: (x) => rules.push(...x),
    setColumnWidth() {}, setRowHeight() {}, setFrozenRows() {}, setFrozenColumns() {} };
  code.SpreadsheetApp = { flush() {}, newConditionalFormatRule: builder };

  const days = gamesPerDay.map((g, i) => ({ label: "D" + (i + 1), games: g }));
  const games = code.buildGameList(days);
  const cols = code.getGameColumns(division);
  const wd = code.getWomensDiv(division, qld, womensDiv);
  code.applyStatusFormulas(sh, [{ dob }], games, cols, division, START_DATE, code.getDivisionTiers(division),
    ROSTER_COLS, cols.length, FIRST_ROW, 1, qld, wd);
  code.applyConditionalFormatting(sh, games, cols, ROSTER_COLS, cols.length, FIRST_ROW, 1, division,
    code.rosterCatchModes(sh, FIRST_ROW, 1, division, START_DATE, qld, wd));

  const idx = (k) => cols.findIndex((c) => c.key === k);
  const cell = (day, game, key) => {
    const gi = games.findIndex((g) => g.dayIdx === day - 1 && g.gameNum === game);
    assert.ok(gi >= 0, "no game " + day + "/" + game);
    return colLetter(ROSTER_COLS + gi * cols.length + idx(key) + 1) + FIRST_ROW;
  };
  const values = {};
  const compiled = {};
  const valueOf = (ref) => {
    if (ref in values) return values[ref];
    const f = formulas[ref];
    if (f === undefined || f === null) return null;
    compiled[ref] = compiled[ref] || compile(f);
    return compiled[ref](valueOf);
  };
  const api = {
    // pitch(day, game, start, p) and catch_(day, game, innings)
    pitch(day, game, start, p = start) { values[cell(day, game, "Start")] = start; if (idx("P") >= 0) values[cell(day, game, "P")] = p; return api; },
    catch_(day, game, inn) { values[cell(day, game, "C")] = inn; return api; },
    status(day, game = 1) { const v = valueOf(cell(day, game, "STATUS")); return v === null ? "" : v; },
    // Background of the C cell: first conditional-format rule that matches
    cColour(day, game = 1) {
      const ref = cell(day, game, "C");
      const col = Number(ref.match(/^[A-Z]+/)[0].split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0));
      for (const r of rules) {
        const hit = r.ranges.find((g) => g.c === col && FIRST_ROW >= g.r && FIRST_ROW < g.r + g.n);
        if (!hit || !r.when || !r.when.f) continue;
        const anchor = r.ranges[0].r;
        if (compile(shiftRows(r.when.f, FIRST_ROW - anchor))(valueOf)) return r.bg;
      }
      return null;
    },
    cBlocked(day, game = 1) { return api.cColour(day, game) === "#222222"; },
    longest: () => Math.max(...Object.values(formulas).filter(Boolean).map((f) => f.length)),
  };
  return api;
}

const AYC18 = { division: "AYC U18", dob: "2009-06-01" };          // 17
const AYC16 = { division: "AYC U16", dob: "2011-06-01" };          // 15
const AYWC  = { division: "AYWC", dob: "2011-06-01" };
const QLD_ADULT  = { division: "AWC", qld: true, womensDiv: 1 };   // no DOB = over 18
const QLD_JUNIOR = { division: "AWC", qld: true, womensDiv: 2, dob: "2011-06-01" }; // 15

// ── Three consecutive days (BA 17.4, 17.5 · BQ 35.9 Short) ───────────────────
for (const [name, cfg] of [["AYC U18", AYC18], ["AYC U16", AYC16], ["AYWC", AYWC], ["QLD Women's adult", QLD_ADULT], ["QLD Women's junior", QLD_JUNIOR]]) {
  test(`${name}: a 3rd consecutive day of pitching is allowed, Short only`, () => {
    const t = team(cfg).pitch(1, 1, 20).pitch(2, 1, 25);
    assert.equal(t.status(3), "Short only");
    t.pitch(3, 1, 28);
    assert.equal(t.status(3), "Nil");
  });
  test(`${name}: more than a Short on the 3rd consecutive day is flagged`, () => {
    const t = team(cfg).pitch(1, 1, 20).pitch(2, 1, 25).pitch(3, 1, 31);
    assert.equal(t.status(3), "⚠️ Review");
  });
  test(`${name}: after three consecutive days, day 4 is rest from pitching AND catching`, () => {
    const t = team(cfg).pitch(1, 1, 20).pitch(2, 1, 25).pitch(3, 1, 10);
    assert.equal(t.status(4), "⛔ Rest, no catching");
    assert.ok(t.cBlocked(4), "C cell on day 4 must be blacked out");
    assert.equal(t.status(5), "", "day 5 is clear");
    assert.ok(!t.cBlocked(5));
  });
  test(`${name}: two Shorts then a day off does not start a run`, () => {
    const t = team(cfg).pitch(1, 1, 20).pitch(2, 1, 25);
    assert.equal(t.status(4), "");
  });
  test(`${name}: an assignment counts even with only P entered (1 batter)`, () => {
    const t = team(cfg).pitch(1, 1, null, 4).pitch(2, 1, 20);
    assert.equal(t.status(3), "Short only");
  });
}

// ── Rest after a pitching assignment ─────────────────────────────────────────
test("AYC U18: Moderate = 1 day rest from pitching, catching allowed next day (BA 17.2, 18.1)", () => {
  const t = team(AYC18).pitch(1, 1, 40);
  assert.equal(t.status(2), "⛔ Rest");
  assert.ok(!t.cBlocked(2), "BA has no catching rest after a Moderate");
  assert.equal(t.status(3), "");
});
test("AYC U18: Major (61-80) = 3 days rest", () => {
  const t = team(AYC18).pitch(1, 1, 75);
  assert.equal(t.status(1), "3 Days");
  for (const d of [2, 3, 4]) assert.match(t.status(d), /^⛔ Rest/);
  assert.equal(t.status(5), "");
});
test("AYC U18: Maximum (81+) = 4 days rest, next day DH/PH/PR only (BA 17.2.1)", () => {
  const t = team({ ...AYC18, gamesPerDay: [1, 1, 1, 1, 1, 1] }).pitch(1, 1, 85);
  assert.equal(t.status(2), "⛔ Rest, DH/PH/PR only");
  assert.ok(t.cBlocked(2));
  assert.equal(t.status(3), "⛔ Rest");
  assert.ok(!t.cBlocked(3));
  assert.equal(t.status(5), "⛔ Rest");
  assert.equal(t.status(6), "");
});
test("AYC U16: Maximum is 76+ (U16 table)", () => {
  assert.equal(team(AYC16).pitch(1, 1, 76).status(2), "⛔ Rest, DH/PH/PR only");
  assert.equal(team(AYC16).pitch(1, 1, 75).status(2), "⛔ Rest");
});
test("QLD Women's adult: Moderate = 1 day rest from pitching and catching (BQ 35.9)", () => {
  const t = team(QLD_ADULT).pitch(1, 1, 35);
  assert.equal(t.status(1), "1 Day");
  assert.equal(t.status(2), "⛔ Rest, no catching");
  assert.ok(t.cBlocked(2));
  assert.equal(t.status(3), "");
});
test("QLD Women's adult: Major = 3 days pitching, 1 day catching (BQ 35.9)", () => {
  const t = team(QLD_ADULT).pitch(1, 1, 70);
  assert.equal(t.status(2), "⛔ Rest, no catching");
  assert.ok(t.cBlocked(2));
  assert.equal(t.status(3), "⛔ Rest");
  assert.ok(!t.cBlocked(3));
  assert.equal(t.status(4), "⛔ Rest");
  assert.equal(t.status(5), "");
});
test("QLD Women's adult: Maximum = DH/PH/PR only next day; 106+ = 5 days (BQ 35.9, 35.10)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [1, 1, 1, 1, 1, 1, 1] }).pitch(1, 1, 106);
  assert.equal(t.status(1), "5 Days");
  assert.equal(t.status(2), "⛔ Rest, DH/PH/PR only");
  assert.equal(t.status(6), "⛔ Rest");
  assert.equal(t.status(7), "");
});
test("QLD Women's adult: Short = no rest", () => {
  const t = team(QLD_ADULT).pitch(1, 1, 30);
  assert.equal(t.status(1), "Nil");
  assert.equal(t.status(2), "");
  assert.ok(!t.cBlocked(2));
});

// ── Same day: one outing, pitcher/catcher ────────────────────────────────────
test("AYC U18: pitched in game 1 = no pitching or catching in game 2 (BA 17.6, 18.1)", () => {
  const t = team({ ...AYC18, gamesPerDay: [2, 1] }).pitch(1, 1, 20);
  assert.equal(t.status(1, 2), "⛔ No pitch or catch");
  assert.ok(t.cBlocked(1, 2));
});
test("AYC U18: Substantial in game 1 = DH/PH/PR only in game 2 (BA 17.2.2)", () => {
  const t = team({ ...AYC18, gamesPerDay: [2, 1] }).pitch(1, 1, 50);
  assert.equal(t.status(1, 2), "⛔ DH/PH/PR only");
  assert.ok(t.cBlocked(1, 2));
});
test("AYC U18: caught in game 1 = no pitching in game 2 (BA 18.1)", () => {
  const t = team({ ...AYC18, gamesPerDay: [2, 1] }).catch_(1, 1, 2);
  assert.equal(t.status(1, 2), "⛔ No pitching");
  assert.ok(!t.cBlocked(1, 2));
});
test("AYC U18: pitching and catching in the same game is flagged (BA 18.1)", () => {
  const t = team(AYC18).pitch(1, 1, 20).catch_(1, 1, 1);
  assert.equal(t.status(1), "⚠️ Review");
});
test("QLD Women's adult: pitched in game 1 = no pitching in game 2, may catch (BQ 35.12, 36)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 1] }).pitch(1, 1, 25);
  assert.equal(t.status(1, 2), "⛔ No pitching");
  assert.ok(!t.cBlocked(1, 2));
});
test("QLD Women's adult: Maximum in game 1 = DH/PH/PR only in game 2 and the next day (BQ 35.10)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 2] }).pitch(1, 1, 98, 104);
  assert.equal(t.status(1, 1), "4 Days");
  assert.equal(t.status(1, 2), "⛔ DH/PH/PR only");
  assert.ok(t.cBlocked(1, 2));
  assert.equal(t.status(2, 1), "⛔ Rest, DH/PH/PR only");
  assert.equal(t.status(2, 2), "⛔ Rest, DH/PH/PR only");
  assert.ok(t.cBlocked(2, 2));
  assert.equal(team({ ...QLD_ADULT, gamesPerDay: [2, 1] }).pitch(1, 1, 80).status(1, 2), "⛔ No pitch or catch", "Major: may still field, not catch");
});
test("QLD Women's adult: catching 5 innings does not stop pitching (BQ 36 is under 18 only)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 1] }).catch_(1, 1, 5);
  assert.equal(t.status(1, 2), "");
});
test("QLD Women's junior: 4+ innings caught = no pitching that day (BQ 36.1)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).catch_(1, 1, 4);
  assert.equal(t.status(1, 2), "⛔ No pitching");
});
test("QLD Women's junior: 3 innings caught then a Short is fine (BQ 36)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).catch_(1, 1, 3).pitch(1, 2, 20);
  assert.equal(t.status(1, 2), "Nil");
});
test("QLD Women's junior: more than a Short = no catching rest of day (BQ 36.2)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).pitch(1, 1, 35);
  assert.ok(t.cBlocked(1, 2));
  assert.ok(!team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).pitch(1, 1, 20).cBlocked(1, 2));
});
test("QLD Women's junior: 13-16 table, Major 61-75", () => {
  assert.equal(team(QLD_JUNIOR).pitch(1, 1, 76).status(1), "4 Days");
});

// ── Unchanged rules ──────────────────────────────────────────────────────────
test("Non-QLD Women's 18+: no limits (BA 17 under-age only)", () => {
  const t = team({ division: "AWC" }).pitch(1, 1, 120).pitch(2, 1, 120).pitch(3, 1, 120);
  assert.equal(t.status(2), "");
  assert.equal(t.status(4), "");
});
test("Non-QLD Women's 16-17: U18 table (BA 17.2)", () => {
  assert.equal(team({ division: "AWC", dob: "2009-06-01" }).pitch(1, 1, 80).status(1), "3 Days");
});
test("Little League: never three consecutive days (LL rule unchanged)", () => {
  const t = team({ division: "LL", dob: "2014-06-01" }).pitch(1, 1, 15).pitch(2, 1, 15);
  assert.equal(t.status(3), "⛔ Rest");
});

// ── Edge cases ───────────────────────────────────────────────────────────────
test("AYC U18: pitching in game 2 of a doubleheader counts toward three consecutive days", () => {
  const t = team({ ...AYC18, gamesPerDay: [2, 2, 1, 1] }).pitch(1, 2, 15).pitch(2, 1, 15);
  assert.equal(t.status(3), "Short only");
  t.pitch(3, 1, 10);
  assert.equal(t.status(4), "⛔ Rest, no catching");
});
test("AYC U18: a rest day from day 2 outranks Short only on day 3", () => {
  const t = team(AYC18).pitch(1, 1, 10).pitch(2, 1, 40);
  assert.equal(t.status(3), "⛔ Rest");
});
test("QLD Women's junior: Substantial in game 1 = DH/PH/PR only in game 2 (BA 17.2.2)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).pitch(1, 1, 50);
  assert.equal(t.status(1, 2), "⛔ DH/PH/PR only");
  assert.ok(t.cBlocked(1, 2));
});
test("Little League: P-only pitching in game 1 blocks game 2", () => {
  const t = team({ division: "LL", dob: "2014-06-01", gamesPerDay: [2, 1] }).pitch(1, 1, null, 3);
  assert.equal(t.status(1, 2), "⛔ No pitching");
});
// ── Daily limit (BA 17.2 + 17.1.2 · BQ 35.1 + 35.4) ─────────────────────────
// "A pitcher reaching his/her daily limit ... is to be removed from the game once
// he/she has completed the batter": the first pitch to the last batter (Start)
// can be at the limit, never past it. P may go past it finishing that batter.
for (const [name, cfg, limit] of [["AYC U16", AYC16, 95], ["AYWC", AYWC, 95], ["AYC U18", AYC18, 105],
  ["QLD Women's adult", QLD_ADULT, 120], ["QLD Women's junior", QLD_JUNIOR, 95],
  ["Non-QLD Women's 16-17", { division: "AWC", dob: "2009-06-01" }, 105]]) {
  test(`${name}: Start at the daily limit (${limit}) is allowed, past it is flagged`, () => {
    assert.notEqual(team(cfg).pitch(1, 1, limit, limit + 4).status(1), "⚠️ Review");
    assert.equal(team(cfg).pitch(1, 1, limit + 1, limit + 3).status(1), "⚠️ Review");
  });
}

// ── Start is what rest is worked out from ────────────────────────────────────
test("P past a Short with no Start is flagged (rest would show Nil)", () => {
  assert.equal(team(AYC18).pitch(1, 1, null, 50).status(1), "⚠️ Review");
  assert.equal(team({ division: "LL", dob: "2014-06-01" }).pitch(1, 1, null, 30).status(1), "⚠️ Review");
});
test("P-only Short (one batter) is not flagged (BA 17.7: still an assignment)", () => {
  assert.equal(team(AYC18).pitch(1, 1, null, 4).status(1), "Nil");
});
test("Start bigger than P is flagged (first pitch to last batter cannot pass the total)", () => {
  assert.equal(team(AYC18).pitch(1, 1, 40, 35).status(1), "⚠️ Review");
});

// ── BQ 36.1: innings caught are counted for the whole DAY ────────────────────
// "if a Player plays the position of catcher and catches a single pitch in their
// fourth innings as catcher in a day, they are not eligible to pitch for the
// remainder of that day."
test("QLD Women's junior: 2 innings caught in game 1 + 2 in game 2 = no pitching (BQ 36.1)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).catch_(1, 1, 2).catch_(1, 2, 2);
  assert.equal(t.status(1, 2), "⛔ No pitching");
});
test("QLD Women's junior: 2 + 1 innings caught = may still pitch (BQ 36.1)", () => {
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).catch_(1, 1, 2).catch_(1, 2, 1);
  assert.equal(t.status(1, 2), "");
});
test("QLD Women's junior: pitch and 2 + 2 innings caught in game 2 = check the order (BQ 36.1)", () => {
  // Fine only if she pitched before the 4th inning caught; the sheet cannot tell
  const t = team({ ...QLD_JUNIOR, gamesPerDay: [2, 1] }).catch_(1, 1, 2).pitch(1, 2, 20).catch_(1, 2, 2);
  assert.equal(t.status(1, 2), "⚠️ Review");
});

// ── Entries on a ⛔ day are flagged (BA 17.11.1 / BQ 35.14.1: using a player
// "who has not had the required rest in either a pitching or defensive capacity")
test("QLD Women's adult: caught the day after a Moderate is flagged (BQ 35.9, live case)", () => {
  // Moderate (42) in Friday game 2, then 3 innings caught in Saturday game 2
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 2, 2] }).pitch(1, 2, 42, 45);
  assert.equal(t.status(2, 2), "⛔ Rest, no catching");
  t.catch_(2, 2, 3);
  assert.equal(t.status(2, 2), "⚠️ Review");
});
test("Pitched on a rest day is flagged", () => {
  const t = team(AYC18).pitch(1, 1, 50);
  assert.equal(t.status(2), "⛔ Rest");
  t.pitch(2, 1, 10);
  assert.equal(t.status(2), "⚠️ Review");
});
test("AYC U18: catching on a ⛔ Rest day (pitching rest only) is fine (BA 17.2, 18.1)", () => {
  const t = team(AYC18).pitch(1, 1, 50).catch_(2, 1, 5);
  assert.equal(t.status(2), "⛔ Rest");
});
test("Pitched in both games of a day is flagged (BA 17.6, BQ 35.12)", () => {
  for (const cfg of [AYC18, QLD_ADULT, QLD_JUNIOR]) {
    const t = team({ ...cfg, gamesPerDay: [2, 1] }).pitch(1, 1, 10).pitch(1, 2, 5);
    assert.equal(t.status(1, 2), "⚠️ Review", cfg.division);
  }
});
test("QLD Women's adult: caught in game 2 after pitching game 1 is not flagged (BQ 36 under 18 only)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 1] }).pitch(1, 1, 20).catch_(1, 2, 5);
  assert.equal(t.status(1, 2), "⛔ No pitching");
});
test("DH/PH/PR only: catching is flagged (BA 17.2.1 / BQ 35.10)", () => {
  const t = team({ ...QLD_ADULT, gamesPerDay: [2, 1] }).pitch(1, 1, 90).catch_(1, 2, 2);
  assert.equal(t.status(1, 2), "⚠️ Review");
  assert.equal(team(AYC18).pitch(1, 1, 90).catch_(2, 1, 1).status(2), "⚠️ Review");
});
test("STATUS formulas stay well inside Google's length limit", () => {
  // A cell holds at most 50,000 characters
  for (const cfg of [AYC18, QLD_ADULT, QLD_JUNIOR, { division: "JL", dob: "2012-06-01" }]) {
    const n = team({ ...cfg, gamesPerDay: [2, 2, 2, 2, 2, 2, 2] }).longest();
    assert.ok(n < 25000, cfg.division + ": " + n);
  }
});

// ── Ruling (Dec 2026): BQ 35.9 rest from catching starts straight away ──────
// "One (1) day rest from catching" after a Moderate or more, and "one (1) day's
// rest ... from pitching and catching" after three Shorts on consecutive days,
// both start with game 2 the same day.
for (const [name, cfg] of [["QLD Women's adult", QLD_ADULT], ["QLD Women's junior", QLD_JUNIOR]]) {
  test(`${name}: Moderate in game 1 = no catching in game 2 (BQ 35.9, starts straight away)`, () => {
    const t = team({ ...cfg, gamesPerDay: [2, 1] }).pitch(1, 1, 31);
    assert.equal(t.status(1, 2), "⛔ No pitch or catch");
    assert.ok(t.cBlocked(1, 2));
    t.catch_(1, 2, 3);
    assert.equal(t.status(1, 2), "⚠️ Review");
  });
  test(`${name}: Short in game 1 (not a 3rd day) = may catch in game 2`, () => {
    const t = team({ ...cfg, gamesPerDay: [2, 1] }).pitch(1, 1, 30);
    assert.equal(t.status(1, 2), "⛔ No pitching");
    assert.ok(!t.cBlocked(1, 2));
  });
  test(`${name}: Short on the 3rd consecutive day in game 1 = no catching in game 2 (BQ 35.9)`, () => {
    const t = team({ ...cfg, gamesPerDay: [1, 1, 2, 1] }).pitch(1, 1, 20).pitch(2, 1, 25);
    assert.equal(t.status(3, 1), "Short only");
    assert.ok(!t.cBlocked(3, 2), "not blocked before she pitches");
    t.pitch(3, 1, 15);
    assert.equal(t.status(3, 2), "⛔ No pitch or catch");
    assert.ok(t.cBlocked(3, 2));
    assert.equal(t.status(4), "⛔ Rest, no catching", "and the 4th day");
  });
}

// ── Pitched and caught in the same game (order not recorded) ────────────────
// Flagged when at least one order would be a breach, so the scorer checks the book.
const LL9 = { division: "LL", dob: "2017-06-01" };
test("Little League: 4+ innings caught and pitched in the same game is flagged (42.1.2)", () => {
  assert.equal(team(LL9).pitch(1, 1, 15).catch_(1, 1, 4).status(1), "⚠️ Review");
});
test("Little League: 41+ pitches and caught in the same game is flagged (42.1.5, live case 62 + 5.1)", () => {
  assert.equal(team(LL9).pitch(1, 1, 41, 44).catch_(1, 1, 1).status(1), "⚠️ Review");
  assert.equal(team(LL9).pitch(1, 1, 62, 67).catch_(1, 1, 5.1).status(1), "⚠️ Review");
});
test("Little League: under 4 innings caught and under 41 pitches in one game is fine (live case 37 + 2)", () => {
  assert.equal(team(LL9).pitch(1, 1, 37, 41).catch_(1, 1, 2).status(1), "2 Days");
  assert.equal(team(LL9).pitch(1, 1, 40, 46).catch_(1, 1, 3).status(1), "2 Days", "P past 40 finishing the batter is fine");
});
test("Little League: catching in game 2 after 41+ in game 1 is flagged (42.1.5)", () => {
  const t = team({ ...LL9, gamesPerDay: [2, 1] }).pitch(1, 1, 45).catch_(1, 2, 2);
  assert.equal(t.status(1, 2), "⚠️ Review");
  assert.notEqual(team({ ...LL9, gamesPerDay: [2, 1] }).pitch(1, 1, 30).catch_(1, 2, 2).status(1, 2), "⚠️ Review");
});
test("Little League: caught, then pitched 21+ in game 1, then caught game 2 is flagged (42.1.3)", () => {
  const t = team({ ...LL9, gamesPerDay: [2, 1] }).catch_(1, 1, 2).pitch(1, 1, 21).catch_(1, 2, 1);
  assert.equal(t.status(1, 2), "⚠️ Review");
  assert.notEqual(team({ ...LL9, gamesPerDay: [2, 1] }).catch_(1, 1, 2).pitch(1, 1, 20).catch_(1, 2, 1).status(1, 2), "⚠️ Review");
});
test("Senior League 15-16: the catcher-to-pitcher limit is 31, not 21 (42.1.3)", () => {
  const sl = { division: "SL", dob: "2010-06-01", gamesPerDay: [2, 1] };   // 16
  assert.notEqual(team(sl).catch_(1, 1, 2).pitch(1, 1, 30).catch_(1, 2, 1).status(1, 2), "⚠️ Review");
  assert.equal(team(sl).catch_(1, 1, 2).pitch(1, 1, 31).catch_(1, 2, 1).status(1, 2), "⚠️ Review");
});
test("QLD Women's junior: 4+ innings caught today and a pitch in the same game is flagged (BQ 36.1)", () => {
  assert.equal(team(QLD_JUNIOR).pitch(1, 1, 20).catch_(1, 1, 4).status(1), "⚠️ Review");
  assert.equal(team(QLD_JUNIOR).pitch(1, 1, 20).catch_(1, 1, 3).status(1), "Nil", "Short + 3 innings is fine");
});
test("QLD Women's adult: Moderate or more and caught in the same game is flagged (BQ 35.9 ruling)", () => {
  assert.equal(team(QLD_ADULT).pitch(1, 1, 31).catch_(1, 1, 2).status(1), "⚠️ Review");
  assert.equal(team(QLD_ADULT).pitch(1, 1, 30).catch_(1, 1, 5).status(1), "Nil", "Short: may catch");
});
test("Non-QLD Women's 18+: pitching and catching in one game is never flagged", () => {
  assert.equal(team({ division: "AWC" }).pitch(1, 1, 90).catch_(1, 1, 5).status(1), "");
});

// ── Ruling (Dec 2026): AYC tables go by the player's age (BA 17.1.4) ─────────
test("AYC U18: a 15-year-old uses the 95 table (Maximum 76+, limit 95)", () => {
  const young = { division: "AYC U18", dob: "2011-06-01" };      // 15
  assert.equal(team(young).pitch(1, 1, 78).status(1), "4 Days");
  assert.equal(team(young).pitch(1, 1, 96, 98).status(1), "⚠️ Review");
  assert.equal(team(AYC18).pitch(1, 1, 78).status(1), "3 Days", "17-year-old: Major 61-80");
});
test("AYC U16: a 16-year-old uses the 105 table", () => {
  assert.equal(team({ division: "AYC U16", dob: "2010-06-01" }).pitch(1, 1, 78).status(1), "3 Days");
});

test("Instructions build for every division", () => {
  for (const d of ["LL", "IL", "JL", "SL", "AYC U16", "AYC U18", "AWC", "AYWC"])
    for (const qld of [false, true]) {
      const info = code.getDivisionInstructions(d, qld, qld && d === "AWC" ? 2 : null);
      assert.ok(info.consecutiveRule && info.twoGameRule && info.catchingRules, d);
      if (d.startsWith("A")) assert.doesNotMatch(info.consecutiveRule, /cannot pitch on three consecutive/, d);
    }
});
