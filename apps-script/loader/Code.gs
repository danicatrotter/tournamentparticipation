// ═══════════════════════════════════════════════════════════════════════
// Tournament Tracker loader - the ONLY file in the Apps Script project.
//
// Paste this once. It downloads the tracker code from GitHub main
// (apps-script/combined/Code.gs) and runs it, so code changes go live by
// themselves within about 5 minutes, with no pasting and no redeploying.
//
// - A copy of the code is kept in Script Properties, so the tracker keeps
//   working if GitHub cannot be reached.
// - New code that does not load (a syntax error) is never switched to; the
//   last working copy stays in use.
// - Run updateNow from the editor (or POST {action:"updateNow"}) to fetch
//   straight away. Visit the web app address to see which build is running.
// ═══════════════════════════════════════════════════════════════════════

var LOADER_URL      = "https://raw.githubusercontent.com/danicatrotter/tournamentparticipation/main/apps-script/combined/Code.gs";
var LOADER_CHECK_MS = 5*60*1000;     // look for new code at most every 5 minutes
var LOADER_PREFIX   = "loaderCode_"; // Script Properties keys
var LOADER_CHUNK    = 2500;          // characters per property (limit is 9 KB each)
var loaderTracker_  = null;          // the loaded code, once per execution

// ── Entry points Google calls by name (web app, triggers, editor) ──
function doPost(e) {
  var data=null;
  try { data=JSON.parse(e.postData.contents); } catch(err) {}
  if(data&&data.action==="updateNow") return loaderJson_(loaderGuard_(function(){ return refreshTrackerCode_(true); }));
  return tracker_().doPost(e);
}
function doGet(e) {
  if(!(e&&e.parameter&&e.parameter.action)) return loaderJson_(loaderGuard_(function(){
    tracker_();
    var p=PropertiesService.getScriptProperties();
    return { status:"Tournament Participation Tracker running", build:p.getProperty(LOADER_PREFIX+"build"),
             checkedAt:new Date(Number(p.getProperty(LOADER_PREFIX+"checkedAt")||0)).toISOString() };
  }));
  return tracker_().doGet(e);
}
function onLadderEdit(e)      { return tracker_().onLadderEdit(e); }
function checkForUpdate(e)    { return tracker_().checkForUpdate(e); }
function authorizeTriggers()  { return tracker_().authorizeTriggers(); }
// Run from the editor to fetch the latest code now
function updateNow() { var r=refreshTrackerCode_(true); Logger.log(JSON.stringify(r)); return r; }

// ── Loading ──
function tracker_() {
  if(!loaderTracker_) loaderTracker_=compileTracker_(trackerSource_());
  return loaderTracker_;
}

// Stored code, refreshed from GitHub when the last check is over 5 minutes old
function trackerSource_() {
  var props=PropertiesService.getScriptProperties();
  var all=props.getProperties();
  var have=!!all[LOADER_PREFIX+"count"];
  if(!have||Date.now()-Number(all[LOADER_PREFIX+"checkedAt"]||0)>LOADER_CHECK_MS){
    try {
      var r=refreshTrackerCode_(false);
      if(r.source) return r.source;
      all=props.getProperties();
      have=!!all[LOADER_PREFIX+"count"];
    } catch(err) {
      if(!have) throw err;
      Logger.log("Using the stored code: "+err.message);
    }
    if(!have) throw new Error("The tracker code has not been downloaded yet. Run updateNow in the Apps Script editor.");
  }
  return storedSource_(all);
}

function storedSource_(all) {
  var n=Number(all[LOADER_PREFIX+"count"]), parts=[];
  for(var i=0;i<n;i++) parts.push(all[LOADER_PREFIX+i]);
  return parts.join("");
}

// Download the code; store it only if it is new and loads without errors.
// Returns { build, changed, source (when downloaded) }
function refreshTrackerCode_(force) {
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(force?30000:2000)) return { changed:false, reason:"Another update is running." };
  try {
    var props=PropertiesService.getScriptProperties();
    var res=UrlFetchApp.fetch(LOADER_URL+"?t="+Date.now(), { muteHttpExceptions:true, headers:{ "Cache-Control":"no-cache" } });
    if(res.getResponseCode()!==200) throw new Error("Downloading the tracker code from GitHub returned "+res.getResponseCode()+".");
    var source=res.getContentText();
    var m=source.match(/\(build ([0-9a-f]+)\)/);
    var build=m?m[1]:"unknown";
    var stored=props.getProperty(LOADER_PREFIX+"build");
    var now=String(Date.now());
    if(build===stored&&!force){
      props.setProperty(LOADER_PREFIX+"checkedAt", now);
      return { build:build, changed:false, source:source };
    }
    try { compileTracker_(source); }
    catch(err) {
      props.setProperty(LOADER_PREFIX+"checkedAt", now);
      throw new Error("The new code on GitHub (build "+build+") does not load, so the previous copy stays in use: "+err.message);
    }
    var save={}, n=0;
    for(var i=0;i<source.length;i+=LOADER_CHUNK) save[LOADER_PREFIX+(n++)]=source.slice(i,i+LOADER_CHUNK);
    save[LOADER_PREFIX+"count"]=String(n);
    save[LOADER_PREFIX+"build"]=build;
    save[LOADER_PREFIX+"checkedAt"]=now;
    props.setProperties(save);                     // one call: no half-written copy
    return { build:build, changed:build!==stored, previous:stored, source:source };
  } finally {
    lock.releaseLock();
  }
}

// Runs the code in its own scope and returns its top-level functions by name
function compileTracker_(source) {
  var names=[], seen={}, re=/^function\s+([A-Za-z_$][\w$]*)/gm, m;
  while((m=re.exec(source))) if(!seen[m[1]]){ seen[m[1]]=true; names.push(m[1]+":"+m[1]); }
  if(!seen.doPost||!seen.doGet) throw new Error("The downloaded file is not the tracker code.");
  return new Function(source+"\n;return {"+names.join(",")+"};")();
}

function loaderGuard_(fn) {
  try { var r=fn(); delete r.source; r.ok=true; return r; }
  catch(err) { return { ok:false, error:err.message }; }
}
function loaderJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
