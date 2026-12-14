// Self-updater tests. Run: npm test
// GitHub's zip download and the Apps Script API are simulated; checks what gets
// installed and deployed.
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
  const props = stored ? { deployedHash: stored } : {};
  const calls = [];
  let content = [{ name: "appsscript", type: "JSON", source: projectManifest }, { name: "Code", type: "SERVER_JS", source: "old" }, ...extra];
  const reply = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === "string" ? body : JSON.stringify(body)) });
  const zipFiles = () => [...githubFiles, "Ladder.test.js", "appsscript.json", "test/formulaEval.js"]
    .map((name) => ({ name: "tournamentparticipation-main/apps-script/" + name,
      text: name === "appsscript.json" ? githubManifest : "// " + name + " @ " + sha }))
    .concat([{ name: "tournamentparticipation-main/src/pages/review.mjs", text: "x" }]);
  ctx.Utilities = {
    unzip: (blob) => blob.files.map((f) => ({ getName: () => f.name, getDataAsString: () => f.text })),
    computeDigest: (alg, text) => [...require("node:crypto").createHash("sha256").update(text).digest()].map((b) => (b > 127 ? b - 256 : b)),
    DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
  };
  ctx.UrlFetchApp = {
    fetch(url, opts = {}) {
      const m = (opts.method || "get").toLowerCase();
      calls.push(m + " " + url.replace(/^https:\/\/[^/]+/, ""));
      if (url.startsWith("https://codeload.github.com/")) {
        const blob = { files: zipFiles(), setContentType: () => blob };
        return { getResponseCode: () => 200, getBlob: () => blob };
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
  assert.match(s.props.deployedHash, /^[0-9a-f]{64}$/);
  assert.ok(!names.includes("Ladder.test") && !names.includes("formulaEval"), "test files are not installed");
  assert.equal(s.calls.filter((c) => c.includes("/zip/refs/heads/main")).length, 1, "one download"); assert.ok(!s.calls.some((c) => c.includes("/repos/")), "no GitHub API calls");
});

test("same code as last time: nothing is changed", () => {
  const first = setup(); first.ctx.checkForUpdate(false);
  const s = setup({ stored: first.props.deployedHash });
  const r = s.ctx.checkForUpdate(false);
  assert.equal(r.updated, false);
  assert.ok(!s.calls.some((c) => c.startsWith("put")));
});

test("the hourly trigger's event object does not force an update", () => {
  const first = setup(); first.ctx.checkForUpdate(false);
  const s = setup({ stored: first.props.deployedHash });
  assert.equal(s.ctx.checkForUpdate({ triggerUid: "1" }).updated, false);
});

test("new permissions in GitHub's manifest: stops before changing anything", () => {
  const more = JSON.parse(MANIFEST); more.oauthScopes.push("https://www.googleapis.com/auth/calendar");
  const s = setup({ githubManifest: JSON.stringify(more) });
  assert.throws(() => s.ctx.checkForUpdate(false), /needs different permissions/);
  assert.ok(!s.calls.some((c) => c.startsWith("put") || c.startsWith("post")));
  assert.equal(s.props.deployedHash, undefined);
});

test("refuses an incomplete GitHub folder", () => {
  const s = setup({ githubFiles: ["Ladder.gs"] });
  assert.throws(() => s.ctx.checkForUpdate(false), /missing Code.gs or Updater.gs/);
  assert.ok(!s.calls.some((c) => c.startsWith("put")));
});
