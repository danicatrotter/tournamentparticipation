// ═══════════════════════════════════════════════════════════════════════
// Self-updater: keeps this Apps Script project in step with GitHub, so the
// code never has to be pasted in by hand again.
//
//   checkForUpdate - if GitHub main has a new commit: copy every .gs file from
//                    apps-script/ into this project, save a new version, and
//                    point the web app deployment at it (same /exec address)
//   Runs every hour (time trigger) and from doPost {action:"updateNow"}.
//
// One-time setup (see docs/auto-update.md):
//   1. Turn on "Google Apps Script API" at https://script.google.com/home/usersettings
//   2. Paste appsscript.json from the repo (adds the permissions below)
//   3. Run setupAutoUpdate once from the editor and allow access
//
// Safety: the manifest (appsscript.json, permissions and web app settings) is
// never changed automatically. If GitHub's manifest asks for different
// permissions, the update stops and says so - a person must paste it.
// ═══════════════════════════════════════════════════════════════════════

var UPDATE_REPO   = "danicatrotter/tournamentparticipation";
var UPDATE_BRANCH = "main";
var UPDATE_DIR    = "apps-script";
var UPDATE_SHA_KEY= "deployedSha";

// Run once from the Apps Script editor: allows access, installs the hourly
// check and installs the current GitHub code straight away.
function setupAutoUpdate() {
  ScriptApp.getProjectTriggers().forEach(function(t){
    if(t.getHandlerFunction()==="checkForUpdate") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("checkForUpdate").timeBased().everyHours(1).create();
  var r=checkForUpdate(true);
  Logger.log(JSON.stringify(r));
  return r;
}

function githubJson(path) {
  var res=UrlFetchApp.fetch("https://api.github.com/repos/"+UPDATE_REPO+path,
    { headers:{ Accept:"application/vnd.github+json" }, muteHttpExceptions:true });
  if(res.getResponseCode()!==200) throw new Error("GitHub "+path+" returned "+res.getResponseCode());
  return JSON.parse(res.getContentText());
}

function scriptApi(method, path, body) {
  var opts={ method:method, muteHttpExceptions:true, contentType:"application/json",
    headers:{ Authorization:"Bearer "+ScriptApp.getOAuthToken() } };
  if(body) opts.payload=JSON.stringify(body);
  var res=UrlFetchApp.fetch("https://script.googleapis.com/v1/projects/"+ScriptApp.getScriptId()+path, opts);
  var code=res.getResponseCode(), text=res.getContentText();
  if(code>=300){
    if(/has not been used|is disabled|SERVICE_DISABLED/.test(text))
      throw new Error("Turn on the Google Apps Script API at https://script.google.com/home/usersettings, then try again.");
    throw new Error("Apps Script API "+method+" "+path+" returned "+code+": "+text.slice(0,300));
  }
  return text ? JSON.parse(text) : {};
}

// Files to install: [{name, type, source}] from GitHub, plus the project's manifest.
// Pure: tested by Updater.test.js.
//   githubFiles: [{name:"Code.gs", source}], current: the project's files,
//   githubManifest: appsscript.json text from GitHub or null
function planProjectFiles(githubFiles, current, githubManifest) {
  var manifest=null;
  current.forEach(function(f){ if(f.name==="appsscript"&&f.type==="JSON") manifest=f; });
  if(!manifest) throw new Error("This project has no appsscript.json.");
  if(githubManifest){
    var want=(JSON.parse(githubManifest).oauthScopes||[]).slice().sort().join(" ");
    var have=(JSON.parse(manifest.source).oauthScopes||[]).slice().sort().join(" ");
    if(want!==have) throw new Error("The new code needs different permissions. Paste apps-script/appsscript.json from GitHub into the project (Project Settings > Show appsscript.json), run setupAutoUpdate once, then it updates itself again.");
  }
  var fromGithub={};
  var files=githubFiles.map(function(f){
    var base=f.name.replace(/\.gs$/,"");
    fromGithub[base]=true;
    return { name:base, type:"SERVER_JS", source:f.source };
  });
  if(!fromGithub.Code||!fromGithub.Updater) throw new Error("GitHub is missing Code.gs or Updater.gs - not updating.");
  // Keep the manifest and anything else in the project that GitHub doesn't have
  current.forEach(function(f){
    if(f.name==="appsscript"||!fromGithub[f.name]) files.push(f);
  });
  return files;
}

// force: install even if this commit was installed before
function checkForUpdate(force) {
  if(force&&typeof force==="object") force=false;        // called by the time trigger
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(1000)) return { updated:false, reason:"An update is already running." };
  try {
    var props=PropertiesService.getScriptProperties();
    var sha=githubJson("/commits/"+UPDATE_BRANCH).sha;
    if(!force&&props.getProperty(UPDATE_SHA_KEY)===sha) return { updated:false, sha:sha.slice(0,7), reason:"Already up to date." };

    var listing=githubJson("/contents/"+UPDATE_DIR+"?ref="+sha);
    var gs=[], manifestText=null;
    listing.forEach(function(item){
      if(item.type!=="file") return;
      var isGs=/\.gs$/.test(item.name), isManifest=item.name==="appsscript.json";
      if(!isGs&&!isManifest) return;
      var res=UrlFetchApp.fetch("https://raw.githubusercontent.com/"+UPDATE_REPO+"/"+sha+"/"+UPDATE_DIR+"/"+item.name);
      if(isGs) gs.push({ name:item.name, source:res.getContentText() });
      else manifestText=res.getContentText();
    });

    var current=scriptApi("get","/content").files||[];
    var files=planProjectFiles(gs, current, manifestText);
    scriptApi("put","/content",{ files:files });
    var label="GitHub "+sha.slice(0,7);
    var version=scriptApi("post","/versions",{ description:label }).versionNumber;

    // Point every versioned web app deployment at the new version (same /exec address)
    var updated=[];
    (scriptApi("get","/deployments").deployments||[]).forEach(function(d){
      var cfg=d.deploymentConfig||{};
      var isWeb=(d.entryPoints||[]).some(function(e){ return e.entryPointType==="WEB_APP"; });
      if(!isWeb||!cfg.versionNumber) return;            // skip the HEAD (test) deployment
      scriptApi("put","/deployments/"+d.deploymentId,{ deploymentConfig:{
        scriptId:ScriptApp.getScriptId(), versionNumber:version,
        manifestFileName:"appsscript", description:label } });
      updated.push(d.deploymentId);
    });
    props.setProperty(UPDATE_SHA_KEY, sha);
    return { updated:true, sha:sha.slice(0,7), version:version, deployments:updated.length,
             files:gs.map(function(f){ return f.name; }) };
  } finally {
    lock.releaseLock();
  }
}
