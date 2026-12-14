// Loader tests (apps-script/loader/Code.gs). Run: npm test
// GitHub and Google's services are simulated; checks that the real combined
// file loads, is stored, is refreshed every 5 minutes, and that bad or
// unreachable code never replaces the working copy.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LOADER = fs.readFileSync(path.join(__dirname, "loader", "Code.gs"), "utf8");
const BUNDLE = fs.readFileSync(path.join(__dirname, "combined", "Code.gs"), "utf8");

function setup({ props = {} } = {}) {
  const net = { status: 200, body: BUNDLE, calls: 0 };
  const clock = { now: 1_000_000 };
  const ctx = { console, Logger: { log() {} } };
  vm.createContext(ctx);
  vm.runInContext(LOADER, ctx);
  ctx.__now = () => clock.now; vm.runInContext("Date.now=function(){ return __now(); }", ctx);
  ctx.UrlFetchApp = { fetch: (url) => { net.calls++; assert.match(url, /raw\.githubusercontent\.com\/.*apps-script\/combined\/Code\.gs/);
    return { getResponseCode: () => net.status, getContentText: () => net.body }; } };
  ctx.PropertiesService = { getScriptProperties: () => ({
    getProperties: () => ({ ...props }), getProperty: (k) => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); }, setProperties: (o) => Object.assign(props, o) }) };
  ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
  ctx.ContentService = { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; }, setContent(x) { this.text = x; return this; } }) };
  // A fresh execution: Apps Script reloads the project for every request
  const run = (fn) => { vm.runInContext("loaderTracker_=null", ctx); return fn(ctx); };
  return { ctx, props, net, clock, run };
}
const build = BUNDLE.match(/\(build ([0-9a-f]+)\)/)[1];
const status = (s) => JSON.parse(s.run((c) => c.doGet({ parameter: {} })).text);

test("first request downloads, stores and runs the combined code", () => {
  const s = setup();
  const r = status(s);
  assert.equal(r.ok, true);
  assert.equal(r.build, build);
  assert.equal(s.net.calls, 1);
  const n = Number(s.props.loaderCode_count);
  let joined = "";
  for (let i = 0; i < n; i++) {
    assert.ok(Buffer.byteLength(s.props["loaderCode_" + i]) < 9000, "each property is under Google's 9 KB limit");
    joined += s.props["loaderCode_" + i];
  }
  assert.equal(joined, BUNDLE);
  const all = Object.entries(s.props).reduce((t, [k, v]) => t + Buffer.byteLength(k) + Buffer.byteLength(v), 0);
  assert.ok(all < 400_000, "well inside the 500 KB Script Properties total");
});

test("requests within 5 minutes use the stored copy; after that GitHub is checked", () => {
  const s = setup();
  status(s); status(s);
  assert.equal(s.net.calls, 1);
  s.clock.now += 5 * 60 * 1000 + 1;
  status(s);
  assert.equal(s.net.calls, 2);
});

test("GitHub unreachable: the stored copy keeps working", () => {
  const s = setup();
  status(s);
  s.clock.now += 10 * 60 * 1000; s.net.status = 503;
  const r = status(s);
  assert.equal(r.ok, true);
  assert.equal(r.build, build);
});

test("broken code on GitHub is not switched to", () => {
  const s = setup();
  status(s);
  s.clock.now += 10 * 60 * 1000;
  s.net.body = BUNDLE.replace(/\(build [0-9a-f]+\)/, "(build deadbeef)") + "\nfunction oops( {";
  const r = status(s);
  assert.equal(r.ok, true);
  assert.equal(r.build, build, "still on the working build");
  const forced = JSON.parse(s.run((c) => c.doPost({ postData: { contents: '{"action":"updateNow"}' } })).text);
  assert.equal(forced.ok, false);
  assert.match(forced.error, /does not load, so the previous copy stays in use/);
});

test("new build on GitHub is picked up, and updateNow fetches straight away", () => {
  const s = setup();
  status(s);
  s.net.body = BUNDLE.replace(/\(build [0-9a-f]+\)/, "(build 12345678)");
  const r = JSON.parse(s.run((c) => c.doPost({ postData: { contents: '{"action":"updateNow"}' } })).text);
  assert.deepEqual([r.ok, r.build, r.previous, r.changed], [true, "12345678", build, true]);
  assert.equal(r.source, undefined, "the code itself is not sent back");
  assert.equal(status(s).build, "12345678");
});

test("no copy yet and GitHub down: a clear error", () => {
  const s = setup();
  s.net.status = 404;
  const r = status(s);
  assert.equal(r.ok, false);
  assert.match(r.error, /returned 404/);
});

test("other requests reach the tracker code", () => {
  const s = setup();
  const r = JSON.parse(s.run((c) => c.doPost({ postData: { contents: "not json" } })).text);
  assert.equal(r.ok, false, "the tracker's own doPost answered");
  assert.equal(s.run((c) => c.onLadderEdit({})), undefined, "edit trigger delegated");
});

test("every function Google calls by name has a loader entry point", () => {
  const ctx = {}; vm.createContext(ctx); vm.runInContext(BUNDLE, ctx);
  const handlers = new Set(["doPost", "doGet", "authorizeTriggers", "checkForUpdate", ctx.LADDER_HANDLER]);
  for (const m of BUNDLE.matchAll(/newTrigger\(\s*"([^"]+)"/g)) handlers.add(m[1]);
  assert.ok(!/newTrigger\(\s*[a-z]/.test(BUNDLE.replace(/newTrigger\(LADDER_HANDLER/g, "")), "trigger names are literal or LADDER_HANDLER");
  const loader = {}; vm.createContext(loader); vm.runInContext(LOADER, loader);
  for (const h of handlers) assert.equal(typeof loader[h], "function", h);
});
