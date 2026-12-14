// The one-file copy (apps-script/combined/Code.gs) must match the source files.
// Run: npm test. If this fails: npm run bundle, then commit the result.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { buildBundle, BUNDLE } from "../scripts/bundle-apps-script.mjs";

test("combined/Code.gs is up to date with the source files", () => {
  assert.equal(fs.readFileSync(BUNDLE, "utf8"), buildBundle(), "Out of date - run: npm run bundle");
});

test("combined/Code.gs runs as one file and has every entry point", () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(BUNDLE, "utf8"), ctx);
  for (const fn of ["doPost", "doGet", "onLadderEdit", "checkForUpdate", "computeLadder", "listTrackerTeams", "setGamesPerDay", "renameTeam"])
    assert.equal(typeof ctx[fn], "function", fn);
});

test("the old hourly updater trigger removes itself", () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(BUNDLE, "utf8"), ctx);
  const deleted = [];
  const trig = (h) => ({ getHandlerFunction: () => h });
  ctx.ScriptApp = { getProjectTriggers: () => [trig("checkForUpdate"), trig("onLadderEdit")], deleteTrigger: (t) => deleted.push(t.getHandlerFunction()) };
  ctx.checkForUpdate({});
  assert.deepEqual(deleted, ["checkForUpdate"]);
});
