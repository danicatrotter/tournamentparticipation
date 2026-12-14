// Self-updater tests. Run: npm test
// GitHub and the Apps Script API are simulated; checks what gets installed and deployed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const MANIFEST = fs.readFileSync(path.join(__dirname, "appsscript.json"), "utf8");

function setup({ sha = "abc1234def", stored = null, projectManifest = MANIFEST, githubManifest = MANIFEST,
  githubFiles = ["Code.gs", "Ladder.gs", "ExistingSheets.gs", "Updater.gs"], extra = [] } = {}) {
  const ctx = { console };
  vm.createContext(ctx);
  for (const f of ["Code.gs", "Ladder.gs", "ExistingSheets.gs", "Updater.gs"]) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), ctx);
  const props = stored ? { deployedSha: stored } : {};
  const calls = [];
  let content = [{ name: "appsscript", type: "JSON", source: projectManifest }, { name: "Code", type: "SERVER_JS", source: "old" }, ...extra];
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === "string" ? body : JSON.stringify(body)) });
  ctx.UrlFetchApp = {
    fetch(url, opts = {}) {
      const m = (opts.method || "get").toLowerCase();
      calls.push(m + " " + url.replace(/^https:\/\/[^/]+/, ""));
      if (url.endsWith("/commits/main")) return reply(200, { sha });
      if (url.includes("/contents/apps-script")) return reply(200, [...githubFiles, "Ladder.test.js", "appsscript.json"].map((name) => ({ name, type: "file" })).concat([{ name: "test", type: "dir" }]));
      if (url.startsWith("https://raw.githubusercontent.com/")) {
        const name = url.split("/").pop();
        return reply(200, name === "appsscript.json" ? githubManifest : "// " + name + " @ " + sha);
      }
      if (url.endsWith("/content") && m === "get") return reply(200, { files: content });
      if (url.endsWith("/content") && m === "put") { content = JSON.parse(opts.payload).files; return reply(200, {}); }
      if (url.endsWith("/versions")) return reply(200, { versionNumber: 42 });
      if (url.endsWith("/deployments") && m === "get") return reply(200, { deployments: [
        { deploymentId: "HEAD-ID", deploymentConfig: {}, entryPoints: [{ entryPointType: "WEB_APP" }] },
        { deploymentId: "LIVE", deploymentConfig: { versionNumber: 41 }, entryPoints: [{ entryPointType: "WEB_APP" }] }] });
      if (url.includes("/deployments/")) { ctx.deployed = JSON.parse(opts.payload); return reply(200, {}); }
      return reply(404, "nope");
    },
  };
  ctx.ScriptApp = { getOAuthToken: () => "tok", getScriptId: () => "SCRIPT" };
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
  ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
  return { ctx, calls, props, content: () => content };
}

test("new commit: every .gs file installed, manifest kept, live web app moved to the new version", () => {
  const s = setup({ extra: [{ name: "MyNotes", type: "SERVER_JS", source: "keep me" }] });
  const r = s.ctx.checkForUpdate(false);
  assert.equal(r.updated, true);
  assert.equal(r.version, 42);
  assert.equal(r.deployments, 1, "HEAD test deployment is left alone");
  const names = s.content().map((f) => f.name).sort();
  assert.deepEqual(names, ["Code", "ExistingSheets", "Ladder", "MyNotes", "Updater", "appsscript"]);
  assert.equal(s.content().find((f) => f.name === "Code").source, "// Code.gs @ abc1234def");
  assert.equal(s.content().find((f) => f.name === "appsscript").source, MANIFEST);
  assert.equal(s.ctx.deployed.deploymentConfig.versionNumber, 42);
  assert.equal(s.props.deployedSha, "abc1234def");
  assert.ok(!s.calls.some((c) => c.includes("Ladder.test.js")), "test files are not installed");
});

test("same commit as last time: nothing is changed", () => {
  const s = setup({ stored: "abc1234def" });
  const r = s.ctx.checkForUpdate(false);
  assert.equal(r.updated, false);
  assert.ok(!s.calls.some((c) => c.startsWith("put")));
});

test("the hourly trigger's event object does not force an update", () => {
  const s = setup({ stored: "abc1234def" });
  assert.equal(s.ctx.checkForUpdate({ triggerUid: "1" }).updated, false);
});

test("new permissions in GitHub's manifest: stops before changing anything", () => {
  const more = JSON.parse(MANIFEST); more.oauthScopes.push("https://www.googleapis.com/auth/calendar");
  const s = setup({ githubManifest: JSON.stringify(more) });
  assert.throws(() => s.ctx.checkForUpdate(false), /needs different permissions/);
  assert.ok(!s.calls.some((c) => c.startsWith("put") || c.startsWith("post")));
  assert.equal(s.props.deployedSha, undefined);
});

test("refuses an incomplete GitHub folder", () => {
  const s = setup({ githubFiles: ["Ladder.gs"] });
  assert.throws(() => s.ctx.checkForUpdate(false), /missing Code.gs or Updater.gs/);
  assert.ok(!s.calls.some((c) => c.startsWith("put")));
});
