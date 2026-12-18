// Tournament Tracker - all Apps Script code in one file (build e3a4ce34)
// GENERATED from apps-script/Code.gs, Ladder.gs, ExistingSheets.gs by `npm run bundle`. Do not edit here.
// The Apps Script project runs this automatically through apps-script/loader/Code.gs.
// It also works pasted as-is: over Code.gs, as the only script file, then Deploy > New version.

// ════════ Code.gs ════════

// ═══════════════════════════════════════════════════════════════════════
// Tournament Participation Tracker — Google Apps Script Web App
// Deploy as Web App: Execute as Me, Anyone can access
// Formatting: formulas + conditional formatting, works for any user
// ═══════════════════════════════════════════════════════════════════════

function doPost(e) {
  var output = ContentService.createTextOutput();
  output.setMimeType(ContentService.MimeType.JSON);
  try {
    var data = JSON.parse(e.postData.contents);
    checkScriptFiles();
    var result;
    // Existing-sheet tools live in ExistingSheets.gs
    if(data.action==="listTeams")       result=listTrackerTeams(data);
    else if(data.action==="addPlayers") result=addPlayersToSheet(data);
    else if(data.action==="addLadder")  result=addLadderToSheet(data);
    else if(data.action==="enableAutoUpdate") result=enableAutoUpdate(data);
    else if(data.action==="setFinalsTeams")   result=setFinalsTeams(data);
    else if(data.action==="setLadderSystem")  result=setLadderSystemOnSheet(data);
    else if(data.action==="setPlayerDob")     result=setPlayerDob(data);
    else if(data.action==="applyDefaultAges") result=applyDefaultAges(data);
    else if(data.action==="recalculate")      result=recalculateFromSite(data);
    else if(data.action==="renameTeam")       result=renameTeam(data);
    else if(data.action==="setGamesPerDay")   result=setGamesPerDay(data);
    else                                result={ url:createTournamentSheet(data) };
    // Keep the Ladder's "Recalculate" link pointing at the web form's address
    if(data.action&&data.action!=="recalculate"&&data.sheetUrl&&data.siteUrl){
      try{ syncSiteUrl(openTracker(data.sheetUrl), data.siteUrl); }catch(e){ Logger.log("Site URL not updated: "+e.message); }
    }
    // Save pending sheet changes now, so a failure is reported here as JSON
    // and not by Google as an HTML error page after this function returns
    SpreadsheetApp.flush();
    result.ok=true;
    output.setContent(JSON.stringify(result));
  } catch(err) {
    output.setContent(JSON.stringify({ ok:false, error:err.message }));
  }
  return output;
}

// The project needs all the code (one pasted file, apps-script/combined/Code.gs).
// A missing part otherwise shows up as a cryptic "... is not defined" error.
function checkScriptFiles() {
  var missing=[];
  if(typeof computeLadder!=="function")    missing.push("Ladder.gs");
  if(typeof listTrackerTeams!=="function"||typeof setGamesPerDay!=="function") missing.push("ExistingSheets.gs (latest version)");
  if(missing.length) throw new Error("The Apps Script project is missing "+missing.join(" and ")+
    ". Paste apps-script/combined/Code.gs from GitHub over Code.gs, delete any other script files, save, then Deploy → Manage deployments → New version.");
}

// An earlier self-updater installed an hourly trigger that calls this. It is
// no longer used: the trigger removes itself the next time it fires.
function checkForUpdate() {
  ScriptApp.getProjectTriggers().forEach(function(t){
    if(t.getHandlerFunction()==="checkForUpdate") ScriptApp.deleteTrigger(t);
  });
}

// Run this once from the Apps Script editor (select it, click Run, allow access)
// after deploying a version that adds new permissions. A web app running as
// you cannot ask for new permissions by itself, so without this the ladder's
// auto-update trigger cannot be created.
function authorizeTriggers() {
  var n=ScriptApp.getProjectTriggers().length;
  Logger.log("Trigger permission granted. This project has "+n+" trigger(s).");
}

function doGet(e) {
  if(e&&e.parameter&&e.parameter.action==="ladder"&&e.parameter.id){
    return refreshLadderPage(e.parameter.id); // see Ladder.gs
  }
  return ContentService.createTextOutput(
    JSON.stringify({ ok:true, status:"Tournament Participation Tracker running" })
  ).setMimeType(ContentService.MimeType.JSON);
}

// ── Column schema ─────────────────────────────────────────────────────────────
function getGameColumns(division) {
  var hasDO = (division==="LL"||division==="IL"||division==="JL");
  var cols = [];
  if (hasDO) cols.push({ key:"DO",    label:"DO",    width:44  }); // fits "YES"
  cols.push(   { key:"Start", label:"Start", width:42  }); // fits 3 digits
  cols.push(   { key:"P",     label:"P",     width:38  }); // fits 3 digits
  cols.push(   { key:"STATUS",label:"STATUS",width:150 }); // fits "⛔ Rest, DH/PH/PR only"
  cols.push(   { key:"C",     label:"C",     width:38  }); // fits 3 digits
  return cols;
}

function colIdx(cols, key) {
  for (var i=0; i<cols.length; i++) { if (cols[i].key===key) return i; }
  return -1;
}

// STATUS label when a player may not pitch in this game (catching is a separate check)
var NO_PITCHING = "⛔ No pitching";

// Pitching rule set that applies to a player:
//   "adult"   non-QLD AWC 18+: no pitching limits (BA 17 is under-age only)
//   "adultbq" QLD AWC 18+: BQ 35 limits and rest; may pitch and catch the same day
//   "bq36"    QLD AWC under 18: BQ 35 plus BQ 36 pitcher/catcher rule
//   "strict"  AYC U16/U18, AYWC, non-QLD AWC under 18: BA 17 and 18.1
//   "ll"      Little League divisions
function catchMode(division, age, qld) {
  if(division==="AWC"&&age>=18) return qld ? "adultbq" : "adult";
  if(qld&&division==="AWC") return "bq36";
  if(division==="AYC U16"||division==="AYC U18"||division==="AWC"||division==="AYWC") return "strict";
  return "ll";
}

// catchMode for every roster row, from the DOB notes
function rosterCatchModes(sh, firstRow, numP, division, startDate, qld, womensDiv) {
  var notes=numP>0 ? sh.getRange(firstRow,1,numP,1).getNotes() : [];
  return notes.map(function(n){
    var m=String(n[0]||"").match(/DOB:([\d-]+)/);
    var age=getPlayerAge(m?m[1]:"",startDate,division)||getDefaultAge(division,womensDiv);
    return catchMode(division, age, qld);
  });
}

// ── Pitch tiers per division ──────────────────────────────────────────────────
function getDivisionTiers(division) {
  if (division==="AYC U18") {
    return [{max:30,rest:0},{max:45,rest:1},{max:60,rest:2},{max:80,rest:3},{max:9999,rest:4}];
  }
  if (division==="SL"||division==="AYC U16"||division==="AWC"||division==="AYWC") {
    return [{max:30,rest:0},{max:45,rest:1},{max:60,rest:2},{max:75,rest:3},{max:9999,rest:4}];
  }
  // LL, IL, JL
  return [{max:20,rest:0},{max:35,rest:1},{max:50,rest:2},{max:65,rest:3},{max:9999,rest:4}];
}

// Build a nested IF rest-days formula for a single cell reference.
// Returns a number 0-4 or "" if blank.
function restDaysFormula(cellRef, tiers) {
  // Build inside-out
  var inner = String(tiers[tiers.length-1].rest);
  for (var i=tiers.length-2; i>=0; i--) {
    inner = "IF("+cellRef+"<="+tiers[i].max+","+tiers[i].rest+","+inner+")";
  }
  return "IF(OR(ISBLANK("+cellRef+"),"+cellRef+"=0),0,"+inner+")";
}

// Convert a rest-days number formula to a text label
function restDaysLabel(daysFormula) {
  return 'IF(('+daysFormula+')=0,"Nil",IF(('+daysFormula+')=1,"1 Day",('+daysFormula+')&" Days"))';
}

// ── Queensland State Titles (BQ Technical Norms) ──────────────────────────────
// cfg.qldNorms = true: BQ norms apply first, then the Australian / Little League
// rules for anything BQ does not change. BQ changes, by tracker division:
//   AWC  -> BQ Women's State Titles (Nov 2025 v12): roster 12-14; players 17+
//           pitch on the Open table (max 120, Major 61-80, Maximum 81+,
//           106+ = 5 days); pitcher/catcher rule under 18 only.
//   AYWC -> BQ Youth Women (Youth Mar 2026 v13): roster 12-14.
//   Both -> BQ ranking: head-to-head, then fewest runs allowed (ladder "BQ").
//   LL/IL/JL/SL: BQ follows Little League rules, so nothing changes.
function isQldWomens(division, qld) {
  return !!qld && (division==="AWC"||division==="AYWC");
}

// Most pitches allowed in a day for a tier table (BA 17.2, BQ 35.1)
function dailyPitchLimit(tiers) {
  if(tiers===BQ_OPEN_TIERS) return 120;
  return tiers[3].max===80 ? 105 : 95;
}

// BQ Women's Open pitching table (players 17 and over)
var BQ_OPEN_TIERS=[{max:30,rest:0},{max:45,rest:1},{max:60,rest:2},{max:80,rest:3},{max:105,rest:4},{max:9999,rest:5}];

function getPlayerTiers(division, age, qld, divisionTiers) {
  if(qld&&division==="AWC"&&age>=17) return BQ_OPEN_TIERS;
  // BA 17.2: AWC under 18 uses the U18 AYC table; 15 and under keep their own (17.1.4)
  if(!qld&&division==="AWC"&&age>=16&&age<18) return getDivisionTiers("AYC U18");
  // AYC: the table goes by the player's age, whatever the division (BA 17.1.4)
  if(division==="AYC U18"||division==="AYC U16") return getDivisionTiers(age>=16 ? "AYC U18" : "AYC U16");
  return divisionTiers;
}

// Column letter from 1-based number
function colLetter(n) {
  var s="";
  while(n>0){var r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26);}
  return s;
}

// ── Game list ─────────────────────────────────────────────────────────────────
function buildGameList(days) {
  var games=[];
  days.forEach(function(d,di){
    for(var g=1;g<=d.games;g++) games.push({dayIdx:di,gameNum:g,dayLabel:d.label});
  });
  return games;
}

// ── Age calculation ───────────────────────────────────────────────────────────
function calcLeagueAge(dobStr,startDateStr) {
  if(!dobStr) return null;
  try {
    var dob=new Date(dobStr);
    var yr=new Date(startDateStr||new Date()).getFullYear();
    var cutoff=new Date(yr,7,31);
    var age=yr-dob.getFullYear();
    if(new Date(yr,dob.getMonth(),dob.getDate())>cutoff) age--;
    return age;
  } catch(e){return null;}
}

function calcActualAge(dobStr,startDateStr) {
  if(!dobStr) return null;
  try {
    var dob=new Date(dobStr),ref=new Date(startDateStr||new Date());
    var age=ref.getFullYear()-dob.getFullYear();
    var m=ref.getMonth()-dob.getMonth();
    if(m<0||(m===0&&ref.getDate()<dob.getDate())) age--;
    return age;
  } catch(e){return null;}
}

function getPlayerAge(dob,startDate,division) {
  if(!dob) return null;
  if(division==="AYC U16"||division==="AYC U18"||division==="AWC"||division==="AYWC")
    return calcActualAge(dob,startDate);
  return calcLeagueAge(dob,startDate);
}

function getMaxPlayers(division, qld) {
  if(isQldWomens(division, qld)) return 14;
  return {LL:14,IL:14,JL:14,SL:16,"AYC U16":20,"AYC U18":20,AWC:18,AYWC:16}[division]||16;
}

// Age used when a player has no date of birth. Women's (AWC, both divisions):
// treated as over 18. Enter a DOB for every under-18 player.
var ADULT_DEFAULT_AGE = 18;
function getDefaultAge(division, womensDiv) {
  if(division==="AWC") return ADULT_DEFAULT_AGE;
  return {LL:12,IL:12,JL:13,SL:15,"AYC U16":15,"AYC U18":17,AYWC:15}[division]||15;
}

// ── Main creator ──────────────────────────────────────────────────────────────
function createTournamentSheet(data) {
  var tournamentName=data.tournamentName||"Tournament";
  var startDate=data.startDate||"";
  var teams=data.teams||[];
  var email=data.email||"";
  var division=data.division||"JL";
  var finalsTeams=Math.max(0,Math.min(Number(data.finalsTeams)||0,teams.length));
  var qld=data.qldNorms===true;
  var womensDiv=getWomensDiv(division, qld, data.womensDiv);
  var divLabel=divisionLabel(division, womensDiv);

  // Team names drive the ladder and tab names, so they must be unique
  var usedNames={};
  teams.forEach(function(team,i){
    var base=String(team.name||"").trim()||("Team "+(i+1));
    var name=base, n=2;
    while(usedNames[name.toLowerCase()]) name=base+" ("+(n++)+")";
    usedNames[name.toLowerCase()]=true;
    team.name=name;
  });

  var ss=SpreadsheetApp.create(tournamentName);
  var spreadsheetId=ss.getId();
  var defaultSheet=ss.getSheets()[0];

  var webAppUrl="";
  try{ webAppUrl=ScriptApp.getService().getUrl()||""; }catch(e){}
  var cfg={
    tournamentName:tournamentName,startDate:startDate,division:division,teams:teams,
    finalsTeams:finalsTeams,spreadsheetId:spreadsheetId,webAppUrl:webAppUrl,qldNorms:qld
  };
  if(cleanSiteUrl(data.siteUrl)) cfg.siteUrl=cleanSiteUrl(data.siteUrl);
  if(womensDiv) cfg.womensDiv=womensDiv;
  cfg.ladderSystem=getLadderSystem({division:division,ladderSystem:data.ladderSystem,qldNorms:qld});

  var configSheet=ss.insertSheet("__config__");
  configSheet.getRange(1,1).setValue(JSON.stringify(cfg));
  configSheet.hideSheet();

  var instrSheet=ss.insertSheet("📋 Instructions — "+divLabel);
  SpreadsheetApp.flush();
  buildInstructionsSheet(instrSheet,division,tournamentName,cfg.ladderSystem,qld,womensDiv);
  SpreadsheetApp.flush();

  // Ladder + Results (see Ladder.gs)
  var ladderSheet=ss.insertSheet(LADDER_SHEET);
  var resultsSheet=ss.insertSheet(RESULTS_SHEET);
  buildResultsSheet(resultsSheet,cfg);
  SpreadsheetApp.flush();

  teams.forEach(function(team){
    var teamDays=team.days||[];
    var games=buildGameList(teamDays);
    var cols=getGameColumns(division);
    var sh=ss.insertSheet(team.name||"Team");
    SpreadsheetApp.flush();
    buildTeamSheet(sh,team,games,cols,tournamentName,startDate,division,qld,womensDiv);
    SpreadsheetApp.flush();
  });

  try{ss.deleteSheet(defaultSheet);}catch(e){}
  ss.setActiveSheet(ladderSheet);
  ss.moveActiveSheet(1);
  ss.setActiveSheet(resultsSheet);
  ss.moveActiveSheet(2);
  ss.setActiveSheet(instrSheet);
  ss.moveActiveSheet(1);

  // Auto-update the ladder when results are entered. If this fails (e.g. the
  // script has not been re-authorised for triggers) the sheet is still created
  // and the "Recalculate ladder" link on the Ladder tab still works.
  try{ protectTrackerTabs(ss); }
  catch(e){ Logger.log("Tabs not protected: "+e.message); }

  try{ installLadderTrigger(ss); }
  catch(e){ Logger.log("Ladder trigger not installed: "+e.message); }
  updateLadder(ss); // after the trigger, so the Ladder tab shows whether auto-update is on

  if(email){
    DriveApp.getFileById(spreadsheetId).addEditor(email);
    MailApp.sendEmail({
      to:email,
      subject:tournamentName+" — Participation Tracker Ready",
      body:
        "Your Tournament Participation Tracker for "+tournamentName+" is ready.\n\n"+
        "Open it here: https://docs.google.com/spreadsheets/d/"+spreadsheetId+"/edit\n\n"+
        "Competition Division: "+divLabel+(qld?" (QLD State Titles - BQ Technical Norms)":"")+"\n\n"+
        "─────────────────────────────\n"+
        "TO MAKE YOURSELF THE OWNER:\n"+
        "Open the spreadsheet, then go to File → Make a copy.\n"+
        "Your copy will be fully owned by you in your Google Drive.\n\n"+
        "To keep the Ladder updating automatically in your copy:\n"+
        "1. Share the copy with "+(trackerAccountEmail()||"the tracker's Google account")+" as Editor.\n"+
        "2. On the tracker website, open Existing Tracker, paste the copy's link and click Load,\n"+
        "   then click Turn On Auto-Update & Recalculate.\n"+
        "Enter results in ONE sheet only (the copy or the original), not both.\n"+
        "─────────────────────────────",
    });
  }
  return "https://docs.google.com/spreadsheets/d/"+spreadsheetId+"/edit";
}

// ── Build one team sheet ──────────────────────────────────────────────────────
function buildTeamSheet(sh,team,games,cols,tournamentName,startDate,division,qld,womensDiv) {
  var ROSTER_COLS=3;
  var GAME_COLS=cols.length;
  var totalCols=ROSTER_COLS+games.length*GAME_COLS;
  var players=team.players||[];
  var numP=players.length;
  var totalRows=3+numP;
  var firstRow=4;
  var tiers=getDivisionTiers(division);

  var iDO   =colIdx(cols,"DO");
  var iP    =colIdx(cols,"P");
  var iStart=colIdx(cols,"Start");
  var iStat =colIdx(cols,"STATUS");
  var iC    =colIdx(cols,"C");

  sh.clearContents();sh.clearFormats();sh.clearConditionalFormatRules();

  // ── Colours ───────────────────────────────────────────────────────────────
  var H1="#1a3a5c",H1F="#ffffff";
  var H2="#2d6a9f",H2F="#ffffff";
  var H3="#4a90c4",H3F="#ffffff";
  var ODD="#ffffff",EVEN="#f5f5f5";
  var TEXT="#1a1a1a",FONT="Open Sans",FS=11;

  // ── Batch write header + player rows ─────────────────────────────────────
  var values=[],bgs=[],fcs=[],fws=[],has=[],ffs=[],fss=[];

  function makeRow(len,bg,fc,fw,ha){
    var rv=[],rb=[],rf=[],rw=[],rh=[],rff=[],rfs=[];
    for(var i=0;i<len;i++){
      rv.push("");rb.push(bg);rf.push(fc);rw.push(fw||"normal");
      rh.push(ha||"CENTER");rff.push(FONT);rfs.push(FS);
    }
    return {v:rv,b:rb,f:rf,w:rw,h:rh,ff:rff,fs:rfs};
  }

  var r1=makeRow(totalCols,H1,H1F,"bold","CENTER");
  values.push(r1.v);bgs.push(r1.b);fcs.push(r1.f);fws.push(r1.w);has.push(r1.h);ffs.push(r1.ff);fss.push(r1.fs);

  var r2=makeRow(totalCols,H2,H2F,"bold","CENTER");
  r2.v[0]="Roster";r2.v[1]="";r2.v[2]=""; // merged below; game cols set by day label merge
  games.forEach(function(g,gi){r2.v[ROSTER_COLS+gi*GAME_COLS]="Game "+g.gameNum;});
  values.push(r2.v);bgs.push(r2.b);fcs.push(r2.f);fws.push(r2.w);has.push(r2.h);ffs.push(r2.ff);fss.push(r2.fs);

  var r3=makeRow(totalCols,H3,H3F,"bold","CENTER");
  r3.v[0]="Surname";r3.v[1]="First Name";r3.v[2]="#";
  games.forEach(function(g,gi){
    cols.forEach(function(col,ci){r3.v[ROSTER_COLS+gi*GAME_COLS+ci]=col.label;});
  });
  values.push(r3.v);bgs.push(r3.b);fcs.push(r3.f);fws.push(r3.w);has.push(r3.h);ffs.push(r3.ff);fss.push(r3.fs);

  players.forEach(function(p,pi){
    var bg=pi%2===0?ODD:EVEN;
    var row=makeRow(totalCols,bg,TEXT,"normal","CENTER");
    row.v[0]=p.surname||"";row.v[1]=p.firstName||"";row.v[2]=p.number||"";
    row.h[0]="LEFT";row.h[1]="LEFT";
    if(iStat>=0) games.forEach(function(g,gi){row.w[ROSTER_COLS+gi*GAME_COLS+iStat]="bold";});
    values.push(row.v);bgs.push(row.b);fcs.push(row.f);fws.push(row.w);
    has.push(row.h);ffs.push(row.ff);fss.push(row.fs);
  });

  var range=sh.getRange(1,1,totalRows,totalCols);
  range.setValues(values);range.setBackgrounds(bgs);range.setFontColors(fcs);
  range.setFontWeights(fws);range.setHorizontalAlignments(has);
  range.setFontFamilies(ffs);range.setFontSizes(fss);
  SpreadsheetApp.flush();

  // ── Row 1 merges ──────────────────────────────────────────────────────────
  sh.getRange(1,1,1,ROSTER_COLS).merge()
    .setValue(tournamentName+" ("+divisionLabel(division,womensDiv)+")")
    .setBackground(H1).setFontColor(H1F).setFontWeight("bold")
    .setFontSize(11).setFontFamily(FONT).setHorizontalAlignment("left");

  var dayGroups={};
  games.forEach(function(g,gi){
    if(!dayGroups[g.dayIdx]) dayGroups[g.dayIdx]={label:g.dayLabel,start:gi,count:0};
    dayGroups[g.dayIdx].count++;
  });
  Object.keys(dayGroups).forEach(function(key){
    var dg=dayGroups[key];
    var col=ROSTER_COLS+dg.start*GAME_COLS+1;
    var span=dg.count*GAME_COLS;
    var cell=sh.getRange(1,col,1,span);
    if(span>1) cell.merge();
    cell.setValue(dg.label).setBackground(H1).setFontColor(H1F)
        .setFontWeight("bold").setHorizontalAlignment("center").setFontFamily(FONT);
  });

  // Merge roster columns in row 2 and label as "Roster"
  sh.getRange(2,1,1,ROSTER_COLS).merge()
    .setValue("Roster").setBackground(H2).setFontColor(H2F)
    .setFontWeight("bold").setHorizontalAlignment("center").setFontFamily(FONT);
  games.forEach(function(g,gi){
    sh.getRange(2,ROSTER_COLS+gi*GAME_COLS+1,1,GAME_COLS).merge();
  });
  SpreadsheetApp.flush();

  // ── Borders ───────────────────────────────────────────────────────────────
  applyTeamBorders(sh,games,cols,ROSTER_COLS,GAME_COLS,numP,totalCols);
  SpreadsheetApp.flush();

  // ── DOB notes ─────────────────────────────────────────────────────────────
  players.forEach(function(p,pi){if(p.dob) sh.getRange(4+pi,1).setNote("DOB:"+p.dob);});

  // ── Column widths + row heights ───────────────────────────────────────────
  sh.setColumnWidth(1,120); // Surname: fixed — header text is long, don't auto-resize
  sh.autoResizeColumn(2);   // First name: fit to header
  sh.autoResizeColumn(3);   // Player number: fit to header
  games.forEach(function(g,gi){
    cols.forEach(function(col,ci){
      sh.setColumnWidth(ROSTER_COLS+gi*GAME_COLS+ci+1,col.width);
    });
  });
  sh.setRowHeight(1,28);sh.setRowHeight(2,24);sh.setRowHeight(3,22);
  for(var r=4;r<4+numP;r++) sh.setRowHeight(r,22);
  sh.setFrozenRows(3);sh.setFrozenColumns(3);
  SpreadsheetApp.flush();

  // ── STATUS formulas + conditional formatting ──────────────────────────────
  if(numP>0){
    applyStatusFormulas(sh,players,games,cols,division,startDate,tiers,
      ROSTER_COLS,GAME_COLS,firstRow,numP,qld,womensDiv);
    applyConditionalFormatting(sh,games,cols,ROSTER_COLS,GAME_COLS,firstRow,numP,division,
      rosterCatchModes(sh,firstRow,numP,division,startDate,qld,womensDiv));
  }
  protectTeamSheet(sh,games,cols,numP);
  SpreadsheetApp.flush();
}

// ── Protection (warning only) ─────────────────────────────────────────────────
// Typing over a formula, a header or the hidden setup shows Google's "you are
// editing a protected range" warning, which the scorer can still accept (e.g.
// to type ✅ Verified over a STATUS cell). Entry cells give no warning.
var PROTECT_NOTE="Tournament tracker: formulas and headers - use the website's Existing Tracker tools to change these";

function warnProtect(sh, unprotected) {
  if(!sh) return null;
  var p=null;
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function(x){
    if(x.getDescription()===PROTECT_NOTE) p=x;
  });
  if(!p){
    var existing=sh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    if(existing.length) return null;            // someone's own protection: leave it alone
    p=sh.protect().setDescription(PROTECT_NOTE);
  }
  p.setWarningOnly(true);
  p.setUnprotectedRanges(unprotected||[]);
  return p;
}

// Entry columns of a team tab: [{col, len}] runs of 1-based columns, STATUS left out
function teamEntryColumns(games, cols, ROSTER_COLS) {
  var G=cols.length, iStat=colIdx(cols,"STATUS"), runs=[{col:1,len:ROSTER_COLS}];
  games.forEach(function(g,gi){
    var base=ROSTER_COLS+gi*G+1;
    if(iStat<0){ runs.push({col:base,len:G}); return; }
    if(iStat>0) runs.push({col:base,len:iStat});
    if(iStat<G-1) runs.push({col:base+iStat+1,len:G-iStat-1});
  });
  return runs;
}

function protectTeamSheet(sh, games, cols, numP) {
  if(numP<=0) return warnProtect(sh, []);
  var ranges=teamEntryColumns(games,cols,3).map(function(r){ return sh.getRange(4,r.col,numP,r.len); });
  return warnProtect(sh, ranges);
}

// Setup, Results and Ladder tabs. Results entry cells (Day to No Result) stay free.
function protectTrackerTabs(ss) {
  warnProtect(ss.getSheetByName(CONFIG_SHEET), []);
  warnProtect(ss.getSheetByName(LADDER_SHEET), []);
  var rs=ss.getSheetByName(RESULTS_SHEET);
  if(rs) warnProtect(rs, [rs.getRange(RESULTS_FIRST_ROW,2,Math.max(1,rs.getMaxRows()-RESULTS_FIRST_ROW+1),8)]);
}

// ── Team sheet borders (also redrawn when players are added) ─────────────────
function applyTeamBorders(sh,games,cols,ROSTER_COLS,GAME_COLS,numP,totalCols) {
  if(numP<=0) return;
  var totalRows=3+numP;
  var SM=SpreadsheetApp.BorderStyle.SOLID_MEDIUM;
  var SO=SpreadsheetApp.BorderStyle.SOLID;
  var DARK="#1a3a5c",MID="#999999";
  sh.getRange(1,1,3,totalCols).setBorder(true,true,true,true,null,null,DARK,SM);
  sh.getRange(4,1,numP,totalCols).setBorder(true,true,true,true,null,null,DARK,SM);
  sh.getRange(1,ROSTER_COLS+1,totalRows,1).setBorder(null,true,null,null,null,null,DARK,SM);
  games.forEach(function(g,gi){
    var bc=ROSTER_COLS+gi*GAME_COLS+1;
    sh.getRange(1,bc,totalRows,GAME_COLS).setBorder(true,true,true,true,null,null,DARK,SM);
    sh.getRange(4,bc+1,numP,1).setBorder(null,true,null,null,null,null,MID,SO);
    var si=null;
    cols.forEach(function(col,ci){if(col.key==="STATUS") si=ci;});
    if(si!==null&&si+1<GAME_COLS)
      sh.getRange(4,bc+si+1,numP,1).setBorder(null,true,null,null,null,null,MID,SO);
    sh.getRange(4,bc,numP,GAME_COLS).setBorder(null,null,null,null,null,true,"#dddddd",SO);
  });
  if(numP>1) sh.getRange(4,1,numP,ROSTER_COLS).setBorder(null,null,null,null,null,true,"#dddddd",SO);
}

// ── Apply STATUS formulas ─────────────────────────────────────────────────────
// Key design: the STATUS formula for each game is self-contained and references
// only fixed column letters. This keeps formulas short and avoids length limits.
function applyStatusFormulas(sh,players,games,cols,division,startDate,divisionTiers,
    ROSTER_COLS,GAME_COLS,firstRow,numP,qld,womensDiv) {

  var iP    =colIdx(cols,"P");
  var iStart=colIdx(cols,"Start");
  var iStat =colIdx(cols,"STATUS");
  var iC    =colIdx(cols,"C");
  var iDO   =colIdx(cols,"DO");

  // Pre-compute column letters for every game's P, Start, C, STATUS
  var gameInfo=games.map(function(g,gi){
    var base=ROSTER_COLS+gi*GAME_COLS+1;
    return {
      gi:gi,g:g,base:base,
      pLetter:    iP>=0    ? colLetter(base+iP)    : null,
      startLetter:iStart>=0? colLetter(base+iStart): null,
      statLetter: iStat>=0 ? colLetter(base+iStat) : null,
      cLetter:    iC>=0    ? colLetter(base+iC)     : null,
      doLetter:   iDO>=0   ? colLetter(base+iDO)    : null,
    };
  });

  players.forEach(function(p,pi){
    var row=firstRow+pi;
    var R=row.toString();

    // Get player age
    var note=sh.getRange(row,1).getNote()||"";
    var dm=note.match(/DOB:([\d-]+)/);
    var dob=dm?dm[1]:(p.dob||"");
    var age=getPlayerAge(dob,startDate,division)||getDefaultAge(division,womensDiv);
    var tiers=getPlayerTiers(division,age,qld,divisionTiers);
    // AWC 18+: no limits under Australian norms; BQ (QLD) applies the Open table instead
    var noLimit=(division==="AWC"&&age>=18&&!qld);
    var mode=catchMode(division, age, qld);
    // Pitcher/catcher rule by mode (see catchMode):
    //   adult, adultbq: 18+ may pitch and catch the same day (BA 18.1 exception, BQ 36 under 18 only)
    //   bq36:   BQ 36: 4+ innings caught = no pitching that day; more than a Short = no catching
    //   strict: BA 18.1: no pitching and catching on the same day
    var noCatchRules=(mode==="adult"||mode==="adultbq");
    var bq36=(mode==="bq36");
    var noPitchCatch=(mode==="strict");
    // Divisions where pitching in both games of a DH is allowed
    // (JL non-age12 and SL): pitch counts add together for rest purposes
    var canPitchBothGames=(division==="JL"&&age!==12)||division==="SL";


    gameInfo.forEach(function(gi_info,gi){
      if(iStat<0) return;
      var statCell=sh.getRange(row,gi_info.base+iStat);

      if(noLimit){statCell.setValue("");return;}

      var pRef    =gi_info.pLetter     ? gi_info.pLetter+R     : null;
      var stRef   =gi_info.startLetter ? gi_info.startLetter+R : null;
      var cRef    =gi_info.cLetter     ? gi_info.cLetter+R     : null;
      var dayIdx  =gi_info.g.dayIdx;
      var gameNum =gi_info.g.gameNum;

      // Start is the ONLY column used for rest-day calculations
      if(!stRef) return;

      // ── Rest basis ───────────────────────────────────────────────────
      // For game 2 in JL(non-age12)/SL: sum both games Start — combined
      // pitch count from both DH games drives the rest requirement.
      var basisExpr = stRef;
      if(canPitchBothGames && gameNum===2){
        var g1forBasis=null;
        gameInfo.forEach(function(prev){
          if(prev.g.dayIdx===dayIdx&&prev.g.gameNum===1&&prev.startLetter)
            g1forBasis=prev;
        });
        if(g1forBasis)
          basisExpr='('+g1forBasis.startLetter+R+'+'+stRef+')';
      }

      // ── Rest days for THIS game ───────────────────────────────────────
      var thisDays  = restDaysFormula(basisExpr, tiers);
      var thisLabel = restDaysLabel(thisDays);

      // Any pitch is an assignment (BA 17.7): Start or P above 0
      var pitchedExpr=function(info){
        var parts=[];
        if(info.startLetter) parts.push(info.startLetter+R+">0");
        if(info.pLetter)     parts.push(info.pLetter+R+">0");
        return parts.length>1 ? "OR("+parts.join(",")+")" : parts[0];
      };
      var anyOf=function(parts){
        return parts.length===1 ? parts[0] : "OR("+parts.join(",")+")";
      };
      var pitchedHere=pitchedExpr(gi_info);

      // Games of each earlier day, keyed by dayIdx
      var prevDayData={}, prevDayInfo={};
      gameInfo.forEach(function(prev,pgi){
        if(pgi>=gi) return;
        if(!prev.startLetter) return;
        var pd=prev.g.dayIdx;
        if(pd===dayIdx) return;
        if(!prevDayData[pd]){ prevDayData[pd]=[]; prevDayInfo[pd]=[]; }
        prevDayData[pd].push(prev.startLetter+R);
        prevDayInfo[pd].push(prev);
      });
      // Pitched on day d (any game)
      var pitchedOnDay=function(d){
        var infos=prevDayInfo[d];
        return infos ? anyOf(infos.map(pitchedExpr)) : null;
      };

      // ── Rest from earlier days ───────────────────────────────────────
      var blackoutParts=[];
      Object.keys(prevDayData).forEach(function(pd){
        pd=Number(pd);
        var gap=dayIdx-pd;
        if(gap<=0) return;
        var stRefs=prevDayData[pd];
        if(canPitchBothGames && stRefs.length>1){
          // JL/SL DH: sum all games on that day — combined pitch count drives rest
          var sumExpr='('+stRefs.join('+')+')';
          var anyPitched='OR('+stRefs.map(function(s){return s+'>0';}).join(',')+')';
          var prevDays=restDaysFormula(sumExpr,tiers);
          blackoutParts.push("AND("+anyPitched+",("+prevDays+")>="+gap+")");
        } else {
          stRefs.forEach(function(ref){
            var prevDays=restDaysFormula(ref,tiers);
            blackoutParts.push("AND("+ref+">0,("+prevDays+")>="+gap+")");
          });
        }
      });

      var p1=pitchedOnDay(dayIdx-1), p2=pitchedOnDay(dayIdx-2), p3=pitchedOnDay(dayIdx-3);
      var thirdDay=(p1&&p2) ? "AND("+p1+","+p2+")" : null;
      var maxCond=null, noCatchParts=[];
      if(mode==="ll"){
        // Little League: never pitch on three consecutive days
        if(thirdDay) blackoutParts.push(thirdDay);
      } else {
        // BA 17.4 / BQ 35.9: pitched on three consecutive days = 1 day's rest
        // from pitching and catching on the 4th day
        if(thirdDay&&p3){
          var day4="AND("+p1+","+p2+","+p3+")";
          blackoutParts.push(day4);
          noCatchParts.push(day4);
        }
        var yest=prevDayData[dayIdx-1];
        if(yest){
          // BA 17.2.1 / BQ 35.10: Maximum = next day DH/PH/PR only
          var maxFrom=tiers[3].max+1;
          maxCond=anyOf(yest.map(function(ref){ return ref+">="+maxFrom; }));
          // BQ 35.9 (QLD Women's): Moderate or more = 1 day's rest from catching
          if(mode==="adultbq"||mode==="bq36")
            noCatchParts.push(anyOf(yest.map(function(ref){ return ref+">="+(tiers[0].max+1); })));
        }
      }

      // Rest label when this game is blank; with pitches entered, the rest it earns
      var normalStatus=(mode!=="ll"&&thirdDay)
        ? 'IF('+pitchedHere+','+thisLabel+',IF('+thirdDay+',"Short only",""))'
        : 'IF('+pitchedHere+','+thisLabel+',"")';

      // ── Game 2 same-day blocking ──────────────────────────────────────
      var g2blockPart=null, g2Label=NO_PITCHING, g2Formula=null;
      if(gameNum===2){
        var g1=null;
        gameInfo.forEach(function(prev){
          if(prev.g.dayIdx===dayIdx&&prev.g.gameNum===1) g1=prev;
        });
        if(g1&&g1.startLetter){
          var g1st=g1.startLetter+R;
          var g1pitched=pitchedExpr(g1);
          if(division==="JL"){
            g2blockPart=(age===12) ? g1pitched : g1st+'>30';
          } else if(division==="SL"){
            g2blockPart=g1st+'>30';
          } else {
            // LL/IL and Australian divisions: one outing per day (BA 17.6, BQ 35.12)
            g2blockPart=g1pitched;
          }
          // QLD (BQ 35.9): rest from catching starts straight away, so game 2
          // the same day is no catching after a Moderate or more in game 1, or
          // after the 3rd consecutive day's Short (ruling: rest starts at once)
          var bqNoCatch='OR('+g1st+">="+(tiers[0].max+1)+(thirdDay ? ',AND('+thirdDay+','+g1pitched+')' : '')+')';
          if(mode==="strict"||mode==="bq36"){
            // BA 17.2.2: Substantial or more in game 1 = DH/PH/PR only in game 2
            var subst=g1st+">="+(tiers[1].max+1);
            var pitchLabel=(mode==="strict") ? '"⛔ No pitch or catch"'
              : 'IF('+bqNoCatch+',"⛔ No pitch or catch","'+NO_PITCHING+'")';
            g2Formula='IF('+subst+',"⛔ DH/PH/PR only",IF('+g1pitched+','+pitchLabel+',"'+NO_PITCHING+'"))';
          } else if(mode==="adultbq"){
            // BQ 35.10: a Maximum = 1 day's rest before any play except DH/PH/PR,
            // which starts with game 2 the same day
            g2Formula='IF('+g1st+">="+(tiers[3].max+1)+',"⛔ DH/PH/PR only",IF('+bqNoCatch+',"⛔ No pitch or catch","'+NO_PITCHING+'"))';
          }
        }
        // Catcher-to-pitcher block in game 2
        //   strict (BA 18.1): any catching in game 1
        //   bq36 (BQ 36.1) and ll: 4+ innings caught
        if(g1&&g1.cLetter&&!noCatchRules){
          var catchBlock=g1.cLetter+R+(mode==="strict" ? ">0" : ">=4");
          g2blockPart=g2blockPart?"OR("+g2blockPart+","+catchBlock+")":catchBlock;
        }
      }

      // ── Flag conditions ───────────────────────────────────────────────
      var flagParts=[];

      // BA 17.5 / BQ 35.9: the 3rd consecutive day may only be a Short
      if(mode!=="ll"&&thirdDay) flagParts.push("AND("+thirdDay+","+stRef+">"+tiers[0].max+")");

      // BA 17.1.2 / BQ 35.4: at the daily limit the pitcher only finishes the
      // batter, so the first pitch to the last batter cannot be past the limit
      if(mode!=="ll") flagParts.push(stRef+">"+dailyPitchLimit(tiers));

      // Rest is worked out from Start, so P past a Short with no Start (or a
      // Start bigger than P) would show the wrong rest
      if(pRef) flagParts.push("AND("+pRef+">"+tiers[0].max+",ISBLANK("+stRef+"))", "AND("+pRef+">0,"+stRef+">"+pRef+")");

      if(noPitchCatch&&cRef){
        // BA 18.1: pitched and caught on the same day
        var dayCatchRefs=[];
        gameInfo.forEach(function(other){
          if(other.g.dayIdx===dayIdx&&other.cLetter)
            dayCatchRefs.push(other.cLetter+R);
        });
        if(dayCatchRefs.length>0){
          var anyCatch=anyOf(dayCatchRefs.map(function(r){return r+'<>""';}));
          flagParts.push("AND("+pitchedHere+","+anyCatch+")");
        }
      }

      // BQ 36.2: more than a Short assignment (Start 31+) today, then catching
      if(bq36&&cRef){
        var shortParts=[];
        gameInfo.forEach(function(other){
          if(other.g.dayIdx===dayIdx&&other.g.gameNum<=gameNum&&other.startLetter)
            shortParts.push(other.startLetter+R+">=31");
        });
        if(shortParts.length)
          flagParts.push("AND("+anyOf(shortParts)+","+cRef+'<>"")');
      }

      // Pitched and caught in the SAME game. The sheet does not record which came
      // first, so flag every combination that is a breach in at least one order:
      //   ll (42.1.2, 42.1.3, 42.1.5): 4+ innings caught (no pitching after it) or
      //       41+ pitches (no catching after it). Under 4 innings and under 41 is fine.
      //   bq36 (BQ 36.1): 4+ innings caught today, counting this game, with a pitch
      //       here (Start 31+ with catching is already flagged by BQ 36.2 above)
      //   adultbq (BQ 35.9 / 35.10, ruling: rest starts straight away): a Moderate
      //       or more, then catching in the same game
      if(cRef&&stRef){
        var caughtHere=cRef+">0";
        if(mode==="ll"){
          flagParts.push("AND("+pitchedHere+","+caughtHere+",OR("+cRef+">=4,"+stRef+">=41))");
        } else if(bq36){
          var dayC=[cRef];
          gameInfo.forEach(function(other){
            if(other.g.dayIdx===dayIdx&&other.g.gameNum<gameNum&&other.cLetter) dayC.push(other.cLetter+R);
          });
          flagParts.push("AND("+pitchedHere+","+caughtHere+",("+dayC.join("+")+")>=4)");
        } else if(mode==="adultbq"){
          flagParts.push("AND("+caughtHere+","+stRef+">="+(tiers[0].max+1)+")");
        }
      }

      // Little League: catching in game 2 after game 1 ruled it out for the day
      //   42.1.5: 41+ pitches in game 1
      //   42.1.3: caught in game 1 and pitched 21+ (15-16 year olds: 31+) in game 1
      if(mode==="ll"&&gameNum===2&&cRef){
        var g1ll=null;
        gameInfo.forEach(function(prev){
          if(prev.g.dayIdx===dayIdx&&prev.g.gameNum===1) g1ll=prev;
        });
        if(g1ll&&g1ll.startLetter){
          var g1s=g1ll.startLetter+R;
          var noReturn=[g1s+">=41"];
          if(g1ll.cLetter) noReturn.push("AND("+g1ll.cLetter+R+">0,"+g1s+">="+(age>=15?31:21)+")");
          flagParts.push("AND("+cRef+">0,"+anyOf(noReturn)+")");
        }
      }

      if(mode==="ll"&&gameNum===2){
        var g1f=null;
        gameInfo.forEach(function(prev){
          if(prev.g.dayIdx===dayIdx&&prev.g.gameNum===1) g1f=prev;
        });
        if(g1f&&g1f.startLetter){
          // G1 ≥21 pitches and this game has pitches
          flagParts.push("AND("+stRef+">0,"+g1f.startLetter+R+">=21)");
        }
      }

      // ── Assemble final STATUS formula ─────────────────────────────────
      // Same-game catcher block (ll, bq36): 4+ innings caught with no Start yet
      // = do not pitch this player. Start entered first = pitched first.
      var catcherIneligPart=(mode!=="strict"&&!noCatchRules&&cRef&&stRef)
        ? "AND("+stRef+"<=0,"+cRef+">=4)" : null;
      // BQ 36.1: four or more innings caught in a DAY (games 1 and 2 together)
      if(bq36&&cRef&&stRef&&gameNum===2){
        var g1c=null;
        gameInfo.forEach(function(prev){
          if(prev.g.dayIdx===dayIdx&&prev.g.gameNum===1&&prev.cLetter) g1c=prev.cLetter+R;
        });
        if(g1c) catcherIneligPart="AND("+stRef+"<=0,("+g1c+"+"+cRef+")>=4)";
      }

      // Priority (innermost → outermost = lowest → highest):
      //   normal → same-day ⛔ → ⛔ Rest → ⚠️ Review
      var formula=normalStatus;

      if(catcherIneligPart)
        formula='IF('+catcherIneligPart+',"'+NO_PITCHING+'",'+formula+')';
      if(g2blockPart)
        formula='IF('+g2blockPart+','+(g2Formula||'"'+NO_PITCHING+'"')+','+formula+')';

      if(blackoutParts.length>0){
        var restLabel='"⛔ Rest"';
        if(noCatchParts.length) restLabel='IF('+anyOf(noCatchParts)+',"⛔ Rest, no catching",'+restLabel+')';
        if(maxCond) restLabel='IF('+maxCond+',"⛔ Rest, DH/PH/PR only",'+restLabel+')';
        formula='IF('+anyOf(blackoutParts)+','+restLabel+','+formula+')';
      }

      // Entered on a ⛔ day (Australian divisions): pitched while STATUS says no
      // pitching, or caught while it says no catching / DH/PH/PR only
      if(mode!=="ll"&&formula!==normalStatus){
        var stopParts=blackoutParts.slice();
        if(g2blockPart) stopParts.push(g2blockPart);
        if(catcherIneligPart) stopParts.push(catcherIneligPart);
        flagParts.push("AND("+pitchedHere+","+anyOf(stopParts)+")");
        if(cRef) flagParts.push("AND("+cRef+'<>"",REGEXMATCH('+formula+',"catch|DH/"))');
      }

      if(flagParts.length>0)
        formula='IF('+anyOf(flagParts)+',"⚠️ Review",'+formula+')';
      statCell.setFormula("="+formula);
    });
  });
  SpreadsheetApp.flush();
}

// ── Apply conditional formatting ──────────────────────────────────────────────
// Consecutive rows that share a mode: [{mode, runs:[{start,len}]}] (start = 0-based offset)
function groupRuns(modes) {
  var groups={}, order=[];
  for(var i=0;i<modes.length;i++){
    var m=modes[i];
    if(!groups[m]){ groups[m]={mode:m,runs:[]}; order.push(m); }
    var runs=groups[m].runs, last=runs[runs.length-1];
    if(last&&last.start+last.len===i) last.len++; else runs.push({start:i,len:1});
  }
  return order.map(function(m){ return groups[m]; });
}

// modes: catchMode per roster row (rosterCatchModes). Without it every row
// gets the division's under-18 rule.
function applyConditionalFormatting(sh,games,cols,ROSTER_COLS,GAME_COLS,firstRow,numP,division,modes) {
  if(!modes||modes.length!==numP){
    var dm=catchMode(division,0,false);
    modes=[]; for(var mi=0;mi<numP;mi++) modes.push(dm);
  }
  var iDO   =colIdx(cols,"DO");
  var iP    =colIdx(cols,"P");
  var iStart=colIdx(cols,"Start");
  var iStat =colIdx(cols,"STATUS");
  var iC    =colIdx(cols,"C");
  var rules=[];

  games.forEach(function(g,gi){
    var base=ROSTER_COLS+gi*GAME_COLS+1;
    var statLetter=iStat>=0 ? colLetter(base+iStat) : null;

    // ── STATUS colours ────────────────────────────────────────────────
    if(statLetter){
      var statRange=sh.getRange(firstRow,base+iStat,numP,1);

      // ✅ Verified — manual override, bright green, highest priority
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextStartsWith("✅")
        .setBackground("#1e8c3a").setFontColor("#ffffff").setBold(true)
        .setRanges([statRange]).build());
      // Ensure STATUS data cells are centred so ✅ Verified sits correctly
      statRange.setHorizontalAlignment("center").setVerticalAlignment("middle");

      // ⛔ — black
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextStartsWith("⛔")
        .setBackground("#222222").setFontColor("#aaaaaa").setBold(false)
        .setRanges([statRange]).build());

      // Short only — 3rd consecutive day, light blue
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextStartsWith("Short")
        .setBackground("#d6e9ff").setFontColor("#1a4a7a")
        .setRanges([statRange]).build());

      // Nil — green
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextEqualTo("Nil")
        .setBackground("#c8f0c8").setFontColor("#1a7a1a")
        .setRanges([statRange]).build());

      // 1 Day — amber
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextEqualTo("1 Day")
        .setBackground("#ffe066").setFontColor("#7a5000")
        .setRanges([statRange]).build());

      // 2/3/4 Days — deeper amber
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextContains("Days")
        .setBackground("#ffb300").setFontColor("#5a3000")
        .setRanges([statRange]).build());

      // ⚠️ Review — red flag
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenTextStartsWith("⚠️")
        .setBackground("#cc2222").setFontColor("#ffffff")
        .setRanges([statRange]).build());

      // ── P column: black when ⛔, pink when ⚠️ ─────────────────────
      if(iP>=0){
        var pRange=sh.getRange(firstRow,base+iP,numP,1);
        rules.push(SpreadsheetApp.newConditionalFormatRule()
          .whenFormulaSatisfied('=LEFT('+statLetter+firstRow+',1)="⛔"')
          .setBackground("#222222").setFontColor("#888888")
          .setRanges([pRange]).build());
        rules.push(SpreadsheetApp.newConditionalFormatRule()
          .whenFormulaSatisfied('=LEFT('+statLetter+firstRow+',1)="⚠"')
          .setBackground("#ffeeee").setFontColor("#cc0000")
          .setRanges([pRange]).build());
      }

      // ── Start column: black when ⛔ ───────────────────────────────
      if(iStart>=0){
        var startRange=sh.getRange(firstRow,base+iStart,numP,1);
        rules.push(SpreadsheetApp.newConditionalFormatRule()
          .whenFormulaSatisfied('=LEFT('+statLetter+firstRow+',1)="⛔"')
          .setBackground("#222222").setFontColor("#888888")
          .setRanges([startRange]).build());
      }

      // ── C column, by each player's pitcher/catcher rule (catchMode) ──
      //   strict, bq36, adultbq: black when STATUS rules out catching
      //           ("no catching", "No pitch or catch", "DH/PH/PR only")
      //   strict: amber when pitched this game (rest days showing)
      //   bq36:   black once Start is 31+ in this or an earlier game today (BQ 36.2)
      //   ll:     yellow when 41+ pitches (this game or game 1 today)
      //   adult:  never blacked out - 18+ may pitch and catch on the same day
      //   all:    pink when ⚠️ Review
      if(iC>=0){
        var stLet=iStart>=0?colLetter(base+iStart):null;
        var pLet=iP>=0?colLetter(base+iP):null;
        var g1Base=null;
        if(g.gameNum===2){
          games.forEach(function(prev,pi){
            if(prev.dayIdx===g.dayIdx&&prev.gameNum===1) g1Base=ROSTER_COLS+pi*GAME_COLS+1;
          });
        }
        groupRuns(modes).forEach(function(grp){
          var a=firstRow+grp.runs[0].start;   // anchor row for relative formulas
          var ranges=grp.runs.map(function(r){ return sh.getRange(firstRow+r.start,base+iC,r.len,1); });
          var add=function(formula,bg,fg){
            rules.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(formula)
              .setBackground(bg).setFontColor(fg).setRanges(ranges).build());
          };
          if(grp.mode!=="adult"&&grp.mode!=="ll"){
            // STATUS says no catching: "no catching", "No pitch or catch", "DH/PH/PR only"
            add('=OR(ISNUMBER(SEARCH("catch",'+statLetter+a+')),ISNUMBER(SEARCH("DH/",'+statLetter+a+')))',"#222222","#888888");
          }
          if(grp.mode==="strict"){
            // Pitched this game (rest-days label): catching today is not allowed (BA 18.1)
            add('=ISNUMBER(SEARCH("Day",'+statLetter+a+'))',"#ffe0b0","#7a4000");
          } else if(grp.mode==="bq36"){
            var over=[];
            if(stLet) over.push(stLet+a+'>=31');
            if(g1Base!==null&&iStart>=0) over.push(colLetter(g1Base+iStart)+a+'>=31');
            if(over.length) add('='+(over.length>1?'OR('+over.join(',')+')':over[0]),"#222222","#888888");
          } else if(grp.mode==="ll"){
            var p41=[];
            if(stLet) p41.push(stLet+a+'>=41');
            if(pLet)  p41.push(pLet+a+'>=41');
            if(p41.length) add('='+(p41.length>1?'OR('+p41.join(',')+')':p41[0]),'#fff0a0','#7a5000');
            if(g1Base!==null){
              var g41=[];
              if(iStart>=0) g41.push(colLetter(g1Base+iStart)+a+'>=41');
              if(iP>=0)     g41.push(colLetter(g1Base+iP)+a+'>=41');
              if(g41.length) add('='+(g41.length>1?'OR('+g41.join(',')+')':g41[0]),'#fff0a0','#7a5000');
            }
          }
          add('=LEFT('+statLetter+a+',1)="⚠"',"#ffeeee","#cc0000");
        });

      }
    }

    // ── DO column: green YES, red NO ──────────────────────────────────
    if(iDO>=0){
      var doLetter=colLetter(base+iDO);
      var doRange=sh.getRange(firstRow,base+iDO,numP,1);
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=OR(UPPER('+doLetter+firstRow+')="YES",UPPER('+doLetter+firstRow+')="Y")')
        .setBackground("#c8f0c8").setFontColor("#1a7a1a").setBold(true)
        .setRanges([doRange]).build());
      rules.push(SpreadsheetApp.newConditionalFormatRule()
        .whenFormulaSatisfied('=OR(UPPER('+doLetter+firstRow+')="NO",UPPER('+doLetter+firstRow+')="N")')
        .setBackground("#ffcccc").setFontColor("#cc0000").setBold(true)
        .setRanges([doRange]).build());
    }
  });

  sh.setConditionalFormatRules(rules);
  SpreadsheetApp.flush();
}

// ── Division instructions ─────────────────────────────────────────────────────
function getDivisionInstructions(division, qld, womensDiv) {
  var isLL=division==="LL",isIL=division==="IL",isJL=division==="JL",isSL=division==="SL";
  var isAYC16=division==="AYC U16",isAYC18=division==="AYC U18";
  var isAWC=division==="AWC",isAYWC=division==="AYWC";
  var isAYCFam=isAYC16||isAYC18||isAWC||isAYWC;

  var divFull={
    "LL":"Little League (LL)","IL":"Intermediate League (IL)",
    "JL":"Junior League (JL)","SL":"Senior League (SL)",
    "AYC U16":"Australian Youth Championship U16 (AYC U16)",
    "AYC U18":"Australian Youth Championship U18 (AYC U18)",
    "AWC":"Australian Women's Championship (AWC)",
    "AYWC":"Australian Youth Women's Championship (AYWC)",
  }[division]||division;

  var ageSystem=isAYCFam
    ?"Player ages are calculated as their actual age on the tournament start date."
    :"Player ages are calculated using the Little League league age system — how old a player turns between 1 September of the previous year and 31 August of the current season year.";

  var maxP=getMaxPlayers(division, qld);

  var pitchLimits,restTiers,twoGameRule,catchingRules,consecutiveRule,specialRules;
  // Australian Championships Technical Norms (under-age players)
  var BA_TWO_GAME="One pitching outing per day (Technical Norms 17.6). Any pitch counts as an assignment (17.7).\nPitched in Game 1: Game 2 shows ⛔ No pitch or catch (one outing per day, and 18.1 no pitching and catching on the same day).\nSubstantial or more (46+) in Game 1: Game 2 shows ⛔ DH/PH/PR only (17.2.2).\nThe day after a Maximum assignment: DH, pinch hitter or pinch runner only - STATUS shows ⛔ Rest, DH/PH/PR only and the C cell turns black (17.2.1). Other rest days stop pitching only; the player may still catch.";
  var BA_CATCHING="No player may pitch and catch on the same calendar day (Technical Norms 18.1).\nCaught any innings in Game 1: Game 2 shows ⛔ No pitching.\nPitched this game: the C cell turns amber. Catching and pitching on the same day shows ⚠️ Review.";
  var BA_CONSEC="Three consecutive days (Technical Norms 17.4, 17.5): a player may pitch on a 3rd consecutive day, but only a Short assignment (1-30 pitches). The tracker shows Short only on that day and ⚠️ Review if the Start goes past 30.\nAfter pitching on three consecutive days, the 4th day is rest from pitching AND catching: STATUS shows ⛔ Rest, no catching and the C cell turns black.";

  if(isLL){
    pitchLimits="League age 7-8: 50 pitches per day.\nLeague age 9-10: 75 pitches per day.\nLeague age 11-12: 85 pitches per day.\nLeague age 13-14: 95 pitches per day.";
    restTiers="66 or more pitches — 4 calendar days rest\n51-65 pitches — 3 calendar days rest\n36-50 pitches — 2 calendar days rest\n21-35 pitches — 1 calendar day rest\n1-20 pitches — 0 days rest\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value), not the last pitch delivered.";
    twoGameRule="A pitcher cannot pitch in two games in a day (Tournament Rule 4.f).\nOnce a pitcher throws even one pitch in Game 1, Game 2 pitch cells are automatically blacked out.";
    catchingRules="A player who catches 4 or more innings cannot pitch that calendar day.\nA player who catches 3 or fewer innings then pitches 21 or more pitches may not return to catch.\nA player who delivers 41 or more pitches may not catch for the remainder of that day.";
    consecutiveRule="Under no circumstances shall a player pitch in three consecutive calendar days.";
    specialRules="DO (Defensive Outs): All players must complete 3 consecutive Defensive Outs per game. Enter YES or NO. Green = completed, Red = not completed.\nPitchers once removed may not return as pitchers in Little League.";
  } else if(isIL){
    pitchLimits="League age 11-12: 85 pitches per day.\nLeague age 13: 95 pitches per day.";
    restTiers="66 or more pitches — 4 calendar days rest\n51-65 pitches — 3 calendar days rest\n36-50 pitches — 2 calendar days rest\n21-35 pitches — 1 calendar day rest\n1-20 pitches — 0 days rest\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value).";
    twoGameRule="A pitcher cannot pitch in two games in a day (Tournament Rule 4.f).\nOnce a pitcher throws even one pitch in Game 1, Game 2 pitch cells are automatically blacked out.";
    catchingRules="A player who catches 4 or more innings cannot pitch that calendar day.\nA player who catches 3 or fewer innings then pitches 21 or more pitches may not return to catch.\nA player who delivers 41 or more pitches may not catch for the remainder of that day.";
    consecutiveRule="Under no circumstances shall a player pitch in three consecutive calendar days.";
    specialRules="DO (Defensive Outs): All players must complete 3 consecutive Defensive Outs per game. Enter YES or NO.\nPitchers may return to pitch later in the same game but only once per game.";
  } else if(isJL){
    pitchLimits="All Junior League players: 95 pitches per day maximum.";
    restTiers="66 or more pitches — 4 calendar days rest\n51-65 pitches — 3 calendar days rest\n36-50 pitches — 2 calendar days rest\n21-35 pitches — 1 calendar day rest\n1-20 pitches — 0 days rest\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value).";
    twoGameRule="A player who pitches 30 or fewer pitches (Start value) in Game 1 may pitch in Game 2.\nIf the Start value exceeds 30, Game 2 is automatically blacked out.\nEXCEPTION — League Age 12: Cannot pitch in two games in a day regardless of pitch count.";
    catchingRules="A player who catches 4 or more innings cannot pitch that calendar day.\nA player who catches 3 or fewer innings then pitches 21 or more pitches may not return to catch.\nA player who delivers 41 or more pitches may not catch for the remainder of that day.";
    consecutiveRule="Under no circumstances shall a player pitch in three consecutive calendar days.";
    specialRules="DO (Defensive Outs): All players must complete 3 consecutive Defensive Outs per game. Enter YES or NO.\nPitchers may return to pitch later in the same game but only once per game.";
  } else if(isSL){
    pitchLimits="All Senior League players (league age 13-16): 95 pitches per day maximum.";
    restTiers="76 or more pitches — 4 calendar days rest\n61-75 pitches — 3 calendar days rest\n46-60 pitches — 2 calendar days rest\n31-45 pitches — 1 calendar day rest\n1-30 pitches — 0 days rest\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value).";
    twoGameRule="A player who pitches 30 or fewer pitches (Start value) in Game 1 may pitch in Game 2.\nIf the Start value exceeds 30, Game 2 is automatically blacked out.";
    catchingRules="A player who catches 4 or more innings cannot pitch that calendar day.\nA player who catches 3 or fewer innings then pitches 31 or more pitches may not return to catch.\nA player who delivers 41 or more pitches may not catch for the remainder of that day.";
    consecutiveRule="Under no circumstances shall a player pitch in three consecutive calendar days.";
    specialRules="No Defensive Outs (DO) requirement in Senior League.\nPitchers may return to pitch later in the same game but only once per game.";
  } else if(isAYC16||isAYWC){
    pitchLimits="All players (actual age under 16 at tournament start): 95 pitches per day maximum.";
    restTiers="Short (1-30 pitches) — 0 days rest\nModerate (31-45 pitches) — 1 calendar day rest\nSubstantial (46-60 pitches) — 2 calendar days rest\nMajor (61-75 pitches) — 3 calendar days rest\nMaximum (76+ pitches) — 4 calendar days rest\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value).";
    twoGameRule=BA_TWO_GAME;
    catchingRules=BA_CATCHING;
    consecutiveRule=BA_CONSEC;
    specialRules="No Defensive Outs (DO) requirement (Technical Norms 16.1).\nA player once removed from pitching may not pitch again in the same game.";
  } else if(isAYC18){
    pitchLimits="Players 16-17 at tournament start: 105 pitches per day maximum.\nPlayers 15 and under: 95 pitches per day maximum (their own age table, Technical Norms 17.1.4).";
    restTiers="Players 16-17:\nShort (1-30 pitches) - 0 days rest\nModerate (31-45 pitches) - 1 calendar day rest\nSubstantial (46-60 pitches) - 2 calendar days rest\nMajor (61-80 pitches) - 3 calendar days rest\nMaximum (81+ pitches) - 4 calendar days rest\n\nPlayers 15 and under: Major 61-75, Maximum 76+.\n\nRest is calculated from the first pitch thrown to the final batter faced (Start value).";
    twoGameRule=BA_TWO_GAME;
    catchingRules=BA_CATCHING;
    consecutiveRule=BA_CONSEC;
    specialRules="No Defensive Outs (DO) requirement (Technical Norms 16.1).";
  } else if(isAWC){
    pitchLimits="Players 16-17 at tournament start: 105 pitches per day maximum (U18 table, Technical Norms 17.2).\nPlayers 15 and under: 95 pitches per day maximum (17.1.4).\nPlayers aged 18 OR OLDER at tournament start: no pitch limit and no rest requirements apply.";
    restTiers="Players 16-17:\nShort (1-30 pitches) - 0 days rest\nModerate (31-45 pitches) - 1 calendar day rest\nSubstantial (46-60 pitches) - 2 calendar days rest\nMajor (61-80 pitches) - 3 calendar days rest\nMaximum (81+ pitches) - 4 calendar days rest\n\nPlayers 15 and under:\nShort (1-30 pitches) - 0 days rest\nModerate (31-45 pitches) - 1 calendar day rest\nSubstantial (46-60 pitches) - 2 calendar days rest\nMajor (61-75 pitches) - 3 calendar days rest\nMaximum (76+ pitches) - 4 calendar days rest\n\nPlayers 18+ - no limits apply.";
    twoGameRule="Players under 18:\n"+BA_TWO_GAME+"\nPlayers aged 18 or older are not subject to the one-outing-per-day restriction.";
    catchingRules="Players under 18:\n"+BA_CATCHING+"\nEXCEPTION: Players aged 18 or over are exempt from the pitcher/catcher restriction.";
    consecutiveRule="Players under 18:\n"+BA_CONSEC+"\nPlayers aged 18 or older are not subject to consecutive day restrictions.";
    specialRules="No Defensive Outs (DO) requirement (Technical Norms 16.1).\nPlayers 18+ at tournament start: pitch and status cells remain active regardless of pitch count.";
  }

  if(qld&&isAWC) divFull="Women's State Titles - Division "+(womensDiv||1);
  if(qld) divFull+=" - QLD State Titles (BQ Technical Norms first, then Australian norms)";
  if(qld&&isAWC){
    pitchLimits="BQ Women's Technical Norms (Nov 2025) 35.1:\nPlayers 13-16: 95 pitches per day maximum.\nPlayers 17 and over (Open): 120 pitches per day maximum.\nPitch limits follow the player's age, whatever tournament they are in.";
    restTiers="Players 13-16:\nShort (1-30 pitches) — 0 days rest\nModerate (31-45 pitches) — 1 calendar day rest\nSubstantial (46-60 pitches) — 2 calendar days rest\nMajor (61-75 pitches) — 3 calendar days rest\nMaximum (76+ pitches) — 4 calendar days rest\n\nPlayers 17 and over (Open):\nShort (1-30 pitches) — 0 days rest\nModerate (31-45 pitches) — 1 calendar day rest\nSubstantial (46-60 pitches) — 2 calendar days rest\nMajor (61-80 pitches) — 3 calendar days rest\nMaximum (81-105 pitches) — 4 calendar days rest\n106+ pitches — 5 calendar days rest\n\nModerate, Substantial and Major also need 1 day's rest from catching. Maximum needs 1 day's rest from any defensive role (DH, pinch hitter or pinch runner only).\nRest carries over to the next BQ tournament (e.g. Women's into Youth Women's).";
    twoGameRule="A player once removed as a pitcher may not pitch again in the same day (BQ 35.12).\nOnce pitches are recorded in Game 1, Game 2 pitch cells are blacked out.\nUnder 18s with a Substantial or more (46+) in Game 1 may only be DH, pinch hitter or pinch runner in Game 2 (Technical Norms 17.2.2).\nA Maximum (any age): DH, pinch hitter or pinch runner only for the rest of that day and the next day - STATUS shows ⛔ DH/PH/PR only in Game 2 and ⛔ Rest, DH/PH/PR only the next day, and the C cell turns black (BQ 35.10).\nThe day after a Moderate, Substantial or Major (any age): no catching - STATUS shows ⛔ Rest, no catching and the C cell turns black (BQ 35.9).";
    catchingRules="Under 18 only (BQ 36): a player who catches 4 or more innings may not pitch that day, and a pitcher who goes past a Short assignment (31+ pitches) may not catch that day.\nUnder 18s: catching 4+ innings shows ⛔ No pitching for the rest of the day; once a game's Start reaches 31, the C cells for that day turn black and any catching shows ⚠️ Review.\nPlayers 18 and over (and players with no date of birth): may catch after pitching, except where BQ 35.9 rest applies.\nSame day, all ages: after a Moderate or more (31+) in game 1, or a Short on the 3rd consecutive day, the rest from catching starts straight away - game 2 shows ⛔ No pitch or catch and the C cell turns black.";
    consecutiveRule="Three consecutive days (BQ 35.9, all ages): a player may pitch on a 3rd consecutive day, but only a Short assignment (1-30 pitches). The tracker shows Short only on that day and ⚠️ Review if the Start goes past 30.\nAfter pitching on three consecutive days, the 4th day is rest from pitching AND catching: STATUS shows ⛔ Rest, no catching and the C cell turns black.";
    specialRules=(womensDiv===2
      ? "Division 2 (BQ Women's 12.1.2): players must be 14 before the tournament starts.\n6 innings or 1 hr 45 min, whichever comes first (23.2). A new inning does not start with under 5 minutes left.\nRun limit: max 6 runs per inning for the first 3 innings (24.1). A ground-rule double or over-the-fence home run that drives in more than 6 counts all its runs, then the side is out."
      : "Division 1 (BQ Women's 12.1.1): players must be 15 before the tournament starts.\n7 innings or 2 hours, whichever comes first (23.1). A new inning does not start with under 5 minutes left.")+
      "\nTimed games revert to the score at the last completed inning; a tie there is a tied game.\nNo points for an abandoned game.";
  } else if(qld&&isAYWC){
    specialRules+="\nBQ Youth Women (Youth Technical Norms Mar 2026): roster 12-14 players. Age limit: under the age on 31 December of the preceding year.\n7 innings, regulation after 5; 2-hour time limit. Run rule 15 after 5 innings, 8 after 6.\nMax 4 runs per inning in the first 4 innings (the walk-off exception applies).\nRest carries over to the next BQ tournament.";
  } else if(qld){
    specialRules+="\nQLD State Titles: the BQ Youth Technical Norms follow Little League rules for this division, so the limits above apply.";
  }

  return {
    divFull:divFull,maxP:maxP,ageSystem:ageSystem,
    pitchLimits:pitchLimits,restTiers:restTiers,twoGameRule:twoGameRule,
    catchingRules:catchingRules,consecutiveRule:consecutiveRule,specialRules:specialRules,
  };
}

// ── Build instructions sheet ──────────────────────────────────────────────────
function buildInstructionsSheet(sh,division,tournamentName,ladderSystem,qld,womensDiv) {
  sh.clearContents();sh.clearFormats();
  sh.setColumnWidth(1,240);sh.setColumnWidth(2,620);

  var FONT="Open Sans";
  var HB="#1a3a5c",HF="#ffffff",GOLD="#c8a84b",DARK="#1a1a1a";
  var PALE="#f0f4f8",WHITE="#ffffff";
  var GBG="#c8f0c8",GFG="#1a7a1a";
  var ABG="#ffe066",AFG="#7a5000";
  var RBG="#ffcccc",RFG="#cc0000";
  var BBG="#222222",BFG="#888888";
  var FBG="#cc2222",FFG="#ffffff";

  var info=getDivisionInstructions(division,qld,womensDiv);
  var row=1;

  function write(r,label,value,bold){
    sh.getRange(r,1).setValue(label||"").setFontFamily(FONT).setFontSize(10)
      .setFontWeight(bold?"bold":"normal").setFontColor(DARK).setWrap(true).setVerticalAlignment("top");
    sh.getRange(r,2).setValue(value||"").setFontFamily(FONT).setFontSize(10)
      .setFontWeight("normal").setFontColor(DARK).setWrap(true).setVerticalAlignment("top");
    sh.setRowHeight(r,Math.max(22,(value||"").split("\n").length*18));
  }
  function heading(r,text){
    sh.getRange(r,1,1,2).merge().setValue(text).setBackground(HB).setFontColor(HF)
      .setFontFamily(FONT).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");
    sh.setRowHeight(r,28);
  }
  function subheading(r,text){
    sh.getRange(r,1,1,2).merge().setValue(text).setBackground(PALE).setFontColor(HB)
      .setFontFamily(FONT).setFontSize(10).setFontWeight("bold").setVerticalAlignment("middle");
    sh.setRowHeight(r,24);
  }
  function blank(r){sh.setRowHeight(r,8);sh.getRange(r,1,1,2).setBackground(WHITE);}
  function full(r,text,bg,fg){
    sh.getRange(r,1,1,2).merge().setValue(text||"").setBackground(bg||WHITE).setFontColor(fg||DARK)
      .setFontFamily(FONT).setFontSize(10).setWrap(true).setVerticalAlignment("top");
    sh.setRowHeight(r,Math.max(22,(text||"").split("\n").length*18));
  }
  function ck(r,bg,fg,label,meaning){
    sh.getRange(r,1).setValue(label).setBackground(bg).setFontColor(fg)
      .setFontFamily(FONT).setFontSize(10).setFontWeight("bold")
      .setHorizontalAlignment("center").setVerticalAlignment("middle");
    sh.getRange(r,2).setValue(meaning).setFontFamily(FONT).setFontSize(10)
      .setFontColor(DARK).setWrap(true).setVerticalAlignment("middle");
    sh.setRowHeight(r,22);
  }

  // Title
  sh.getRange(row,1,1,2).merge()
    .setValue("⚾  "+tournamentName+" — Participation Tracker Instructions")
    .setBackground(HB).setFontColor(GOLD).setFontFamily(FONT)
    .setFontSize(13).setFontWeight("bold").setVerticalAlignment("middle");
  sh.setRowHeight(row,36);row++;

  sh.getRange(row,1,1,2).merge()
    .setValue("Competition Division: "+info.divFull+
      "   ·   Max roster: "+info.maxP+" players"+
      "   ·   "+((division==="LL"||division==="IL"||division==="JL"||division==="SL")
        ?"League age system (1 Sep – 31 Aug)":"Actual age at tournament start date"))
    .setBackground("#2d6a9f").setFontColor(WHITE).setFontFamily(FONT)
    .setFontSize(10).setFontWeight("bold").setVerticalAlignment("middle");
  sh.setRowHeight(row,24);row++;
  blank(row);row++;

  heading(row,"HOW TO USE THIS SPREADSHEET");row++;
  write(row,"Team tabs","Each team has its own tab at the bottom. Click a team name to open their tracker.\nTo rename a team, use Rename Team on the website's Existing Tracker screen. Renaming a tab by hand disconnects it from the Results, Ladder and tracker tools.\nSTATUS cells, headers and the Ladder show a warning if you edit them: they are calculated. Enter only Start, P, C and DO (and results on the Results tab).",false);row++;
  write(row,"Entering data","After each game enter Start (first pitch to last batter), P (total pitches), C (innings caught), and DO if applicable. Everything else is automatic.\n\nEntry order matters for pitcher/catcher combinations: always enter the role the player performed first. If they pitched first then caught, enter Start before C. If they caught first then pitched, enter C before Start. The system uses entry order to determine eligibility.",false);row++;
  write(row,"Automatic updates","STATUS, colours, and blackouts update instantly as you type. No scripts or triggers — works for anyone who opens the sheet.",false);row++;
  write(row,"Black cells","Black Start, P and STATUS cells mean the player may not pitch in that game; the STATUS cell shows the reason. A black C cell means the player may not catch in that game. Players 18 and over in Women's divisions are never blocked from catching.",false);row++;
  blank(row);row++;

  heading(row,"WHAT TO ENTER IN EACH COLUMN");row++;
  var hasDO=(division==="LL"||division==="IL"||division==="JL");
  if(hasDO){
    write(row,"DO  (Defensive Outs)","Type YES (or Y) if the player completed 3 Defensive Outs. Type NO (or N) if they did not. Turns green for YES, red for NO.",true);row++;
  }
  write(row,"Start  (First Pitch to Last Batter)","The pitch NUMBER of the first pitch thrown to the last batter faced. Enter this before P — it is the only value used to determine rest requirements. STATUS calculates automatically once Start is entered.",true);row++;
  write(row,"P  (Total Pitches)","Total pitches thrown in this game including balls, strikes, and fouls.",true);row++;
  write(row,"STATUS  (automatic — do not type here)","Fills automatically. Shows: Nil (no rest needed), rest days, ⛔ Rest or ⛔ No pitching (blacked out), or ⚠️ Review (human review needed).",true);row++;
  write(row,"⛔ No pitching — Manual Override","If ⛔ No pitching appears incorrectly (e.g. player pitched before catching, confirmed on scorecard), you can clear it manually. Click the STATUS cell, delete its contents, then paste: ✅ Verified\n(Google shows a protected range warning because STATUS holds a formula - click OK to go ahead.)\n\nThe cell will show ✅ Verified in bright green. This overrides the formula for that cell only — all other cells are unaffected. Note: only do this after confirming the order of play on the official scorecard.",false);row++;
  write(row,"C  (Innings Caught)","Number of complete innings caught in this game. Used to enforce pitcher/catcher restrictions.",true);row++;
  blank(row);row++;

  heading(row,"COLOUR KEY — STATUS COLUMN");row++;
  ck(row,GBG,GFG,"Nil","No rest required — player may pitch again the next day if otherwise eligible.");row++;
  ck(row,ABG,AFG,"1 Day","One full calendar day of rest required.");row++;
  ck(row,"#ffb300","#5a3000","2 / 3 / 4 Days","Multiple calendar days rest required.");row++;
  ck(row,BBG,BFG,"⛔ Rest / ⛔ No pitching","Player may not pitch in this game. Do not enter pitches here. Catching is shown separately by the C cell (black = no catching).");row++;
  if(division==="AYC U16"||division==="AYC U18"||division==="AWC"||division==="AYWC"){ ck(row,"#d6e9ff","#1a4a7a","Short only","3rd consecutive day: a Short assignment (1-30 pitches) only.");row++; }
  ck(row,FBG,FFG,"⚠️ Review","Potential rule issue — human review required before this player pitches.");row++;
  if(hasDO){
    ck(row,GBG,GFG,"DO — YES","Completed 3 Defensive Outs.");row++;
    ck(row,RBG,RFG,"DO — NO","Did not complete 3 Defensive Outs.");row++;
  }
  blank(row);row++;

  heading(row,"PITCH LIMITS — COMPETITION DIVISION: "+division);row++;
  info.pitchLimits.split("\n").forEach(function(l){if(!l.trim())return;full(row,l.trim());row++;});
  write(row,"Age system",info.ageSystem,true);row++;
  blank(row);row++;

  heading(row,"REST REQUIREMENTS — COMPETITION DIVISION: "+division);row++;
  subheading(row,"Start value (first pitch to last batter faced) → Rest required");row++;
  info.restTiers.split("\n").forEach(function(l){
    if(!l.trim())return;
    if(l.indexOf("—")>-1){var p=l.split("—");write(row,p[0].trim(),p[1].trim(),false);}
    else{full(row,l.trim(),PALE,HB);}
    row++;
  });
  blank(row);row++;

  heading(row,"DOUBLE-HEADER RULE — COMPETITION DIVISION: "+division);row++;
  info.twoGameRule.split("\n").forEach(function(l){if(!l.trim())return;full(row,l.trim());row++;});
  blank(row);row++;

  heading(row,"PITCHER / CATCHER RESTRICTIONS — COMPETITION DIVISION: "+division);row++;
  info.catchingRules.split("\n").forEach(function(l){if(!l.trim())return;full(row,l.trim());row++;});
  blank(row);row++;

  heading(row,"CONSECUTIVE DAY RULE — COMPETITION DIVISION: "+division);row++;
  info.consecutiveRule.split("\n").forEach(function(l){if(!l.trim())return;full(row,l.trim());row++;});
  blank(row);row++;

  heading(row,"ADDITIONAL NOTES — COMPETITION DIVISION: "+division);row++;
  info.specialRules.split("\n").forEach(function(l){if(!l.trim())return;full(row,l.trim());row++;});
  blank(row);row++;

  heading(row,"⚠️ REVIEW FLAGS — HUMAN ACTION REQUIRED");row++;
  full(row,
    "A ⚠️ Review flag means the tracker has detected a potential rule issue. "+
    "The player has NOT been blocked automatically — a responsible adult must review the scorecard "+
    "and confirm eligibility before the player pitches.\n\n"+
    "To clear a ⚠️ Review flag once checked and confirmed: the flag clears automatically when the "+
    "situation is resolved (e.g. the player does not pitch in that game and no data is entered). "+
    "If the player is confirmed eligible, no action is needed — the flag is advisory only and does not affect other calculations. "+
    "If the player is confirmed not allowed to pitch, remove their Start and P values for that game.");row++;
  blank(row);row++;
  subheading(row,"Flag  —  Meaning  —  Action required");row++;
  if(division==="AYC U16"||division==="AYC U18"||division==="AWC"||division==="AYWC"){
    write(row,"⚠️ Review (pitches)","More than a Short (Start over 30) on a 3rd consecutive day, OR pitching and catching restrictions may have been breached. Review before allowing the player to pitch.",true);row++;
  } else {
    write(row,"⚠️ Review (pitches)","Pitcher threw 21 or more pitches in Game 1 and pitches are entered for Game 2, OR catching and pitching restrictions may have been breached. Review before allowing the player to pitch.",true);row++;
  }
  if(division==="JL"){
    write(row,"⛔ No pitching","Game 2 blacked out. Either League Age 12 restriction applies, or Start value in Game 1 exceeded 30.",true);row++;
  }
  if(division==="SL"){
    write(row,"⛔ No pitching","Start value in Game 1 exceeded 30 - player may not pitch in Game 2.",true);row++;
  }
  write(row,"⛔ Rest","Player is within a mandatory rest period based on their Start value from a previous day.",true);row++;
  if(division==="AYC U16"||division==="AYC U18"||division==="AWC"||division==="AYWC"){
    write(row,"⛔ No pitching","Player may not pitch in this game (e.g. already pitched today - one outing per day, or caught today). It does not stop them catching or fielding.",true);row++;
    write(row,"⛔ No pitch or catch","Pitched earlier today: may not pitch again or catch (one outing per day, no pitching and catching on the same day).",true);row++;
    write(row,"⛔ DH/PH/PR only","Substantial or more earlier today, or a Maximum yesterday: DH, pinch hitter or pinch runner only. The C cell turns black.",true);row++;
    write(row,"⛔ Rest, no catching","Rest from pitching AND catching today (4th day after three consecutive days, or for QLD Women's, the day after a Moderate or more). The C cell turns black.",true);row++;
    write(row,"Short only","Pitched on each of the last two days: a 3rd consecutive day is allowed, but only a Short assignment (1-30 pitches). ⚠️ Review if the Start goes past 30.",true);row++;
  }
  blank(row);row++;

  if(ladderSystem){
    writeLadderInstructions(
      function(label,text,bold){ write(row,label,text,bold); row++; },
      function(){ blank(row); row++; },
      function(text){ heading(row,text); row++; },
      division, ladderSystem, qld, womensDiv);
  }

  heading(row,"MAKING YOURSELF THE OWNER");row++;
  full(row,
    "This spreadsheet was shared to your email as Editor. "+
    "To become the full owner: go to File → Make a copy. "+
    "Your copy will be fully owned by you in Google Drive.\n"+
    "If you make a copy: share the copy with "+(trackerAccountEmail()||"the tracker's Google account")+" as Editor, then on the tracker website open Existing Tracker, "+
    "load the copy's link and click Turn On Auto-Update & Recalculate. Enter results in ONE sheet only.",PALE,DARK);row++;
  blank(row);row++;

  sh.getRange(row,1,1,2).merge()
    .setValue("This tracker is a management aid only. Coaches and managers remain solely responsible for compliance with all pitching rules. When in doubt, consult the official rule book or your Tournament Director.")
    .setBackground(PALE).setFontColor("#666666").setFontFamily(FONT)
    .setFontSize(9).setFontStyle("italic").setWrap(true).setVerticalAlignment("top");
  sh.setRowHeight(row,40);
  sh.setFrozenRows(2);
  SpreadsheetApp.flush();
}

// ════════ Ladder.gs ════════

// ═══════════════════════════════════════════════════════════════════════
// Ladder + finals seeding. Two rule sets, chosen per tournament (cfg.ladderSystem):
//
// "LL"  - Little League pool play (docs/little-league-pool-play-tiebreakers.md)
//   Rank on points (Win 2 · Draw 1 · Loss 0). Ties:
//   1. Head-to-head: a tied team advances only if it beat EVERY other tied team,
//      in EVERY game between them, having played each of them an equal number
//      of times (at least once). The remaining tied teams restart at step 1.
//   2. Once head-to-head cannot be used, the Runs-Allowed Ratio decides ALL
//      remaining places: runs allowed / defensive innings in all pool games
//      (each game counts as 6 innings for LL, 7 otherwise, more if extra
//      innings). Lowest ratio advances.
//   3. Teams level on RA ratio: head-to-head among them, else RA ratio from only
//      games between them. Advances ONE team, then revert to all-games RA.
//   4. Still tied: Tournament Committee decides.
//
// "PCT" - Points percentage (docs/points-percentage-ladder.md)
//   Points % = points / (2 x pool games with an official result) x 100.
//   1. Points % (higher first)
//   2. Runs allowed per inning defended (lower first)
//   3. TQB = runs scored / innings batted - runs allowed / innings defended (higher first)
//   4. Coin toss
//   Head-to-head is not used. Innings are completed turns at bat in the
//   official result, entered per team: a turn ended by the run cap counts as
//   one, a partial turn is left out.
//
// "BQ" - Baseball Queensland State Titles (Women's norms 31-32, Youth norms 29.2)
//   Rank on points (Win 2 · Draw 1 · Loss 0, no points for an abandoned game).
//   If any game was abandoned (No result), rank on points % first, then points.
//   Ties, applied to the tied group and again to every smaller group it splits into:
//   1. Head-to-head: points earned in the games between the tied teams.
//   2. Fewest runs allowed in the games between the tied teams. The team(s) with
//      the fewest go above the rest; each part goes back to step 1.
//   3. Fewest runs allowed against the highest-ranked other team, then the next,
//      and so on (only teams all the tied teams played). Back to step 1.
//   4. Still tied: Tournament Director decides.
//   Innings are not used.
//
// In all of them, a game marked "No result" (abandoned without an official result)
// is excluded entirely.
//
// The ranking core (computeLadder and helpers) is plain JavaScript with no
// Apps Script calls, so it is unit tested with Node: see Ladder.test.js.
// ═══════════════════════════════════════════════════════════════════════

var LADDER_SHEET      = "🏆 Ladder";
var RESULTS_SHEET     = "📝 Results";
var CONFIG_SHEET      = "__config__";
var RESULTS_FIRST_ROW = 4;
var RESULTS_COLS      = 10;
var LADDER_HANDLER    = "onLadderEdit";
var BRACKETS_URL      = "https://www.littleleague.org/downloads/double-elimination-tournament-brackets/";

var NOTE_H2H        = "Head-to-head";
var NOTE_RA         = "Runs-allowed ratio";
var NOTE_H2H_RA     = "Head-to-head (level on RA ratio)";
var NOTE_RA_AMONG   = "RA ratio (games between tied teams)";
var NOTE_UNRESOLVED = "⚠️ Unresolved: Tournament Committee decides";
var NOTE_NO_GAMES   = "No games played yet";
var NOTE_PCT_RA     = "Runs allowed per inning";
var NOTE_PCT_TQB    = "TQB";
var NOTE_COIN       = "⚠️ Coin toss";
var NOTE_BQ_RA      = "Runs allowed (games between tied teams)";
var NOTE_BQ_VS      = "Runs allowed vs ";
var NOTE_BQ_PCT     = "Points % (abandoned games)";
var NOTE_BQ_PTS     = "Points (level on points %)";
var NOTE_BQ_UNRES   = "⚠️ Unresolved: Tournament Director decides";

var LADDER_SYSTEMS = {
  LL:  "Little League (head-to-head, runs-allowed ratio)",
  PCT: "Points % (runs allowed per inning, TQB, coin toss)",
  BQ:  "QLD State Titles (head-to-head, runs allowed)",
};

// womensDiv: 2 for QLD Women's Division 2 (6 innings, BQ Women's 25.2)
function getRegulationInnings(division, womensDiv) {
  return (division==="LL"||(division==="AWC"&&womensDiv===2)) ? 6 : 7;
}

// Division name for titles: QLD Women's State Titles are split into Division 1 and 2
function divisionLabel(division, womensDiv) {
  if(division==="AWC"&&(womensDiv===1||womensDiv===2)) return "Women's Div "+womensDiv;
  return division;
}

// cfg.womensDiv is only valid for AWC with QLD State Titles ticked
function getWomensDiv(division, qld, value) {
  if(!(qld&&division==="AWC")) return null;
  return Number(value)===2 ? 2 : 1;
}

function isLittleLeagueDivision(division) {
  return division==="LL"||division==="IL"||division==="JL"||division==="SL";
}

// qld: Queensland State Titles (BQ Technical Norms) - BQ ranking for the women's
// divisions; LL divisions keep Little League rules; anything else falls back.
function getDefaultLadderSystem(division, qld) {
  if(isLittleLeagueDivision(division)) return "LL";
  if(qld&&(division==="AWC"||division==="AYWC")) return "BQ";
  return "PCT";
}

// For a NEW tracker: the chosen rule set, or the division's default
function getLadderSystem(cfg) {
  return LADDER_SYSTEMS[cfg.ladderSystem] ? cfg.ladderSystem : getDefaultLadderSystem(cfg.division, cfg.qldNorms);
}

// For an EXISTING tracker: the rule set it was created with. Trackers made by
// the first ladder version stored no rule set and always used Little League.
function storedLadderSystem(cfg) {
  return LADDER_SYSTEMS[cfg.ladderSystem] ? cfg.ladderSystem : "LL";
}

// ── Ranking core (pure) ───────────────────────────────────────────────────────

// Innings in baseball notation -> outs. 5 = 15 outs, 5.1 = 16, 5.2 = 17.
// Blank or 0 means the game went the regulation distance.
function inningsToOuts(v, regInnings) {
  var n=Number(v);
  if(v===""||v===null||v===undefined||!isFinite(n)||n<=0) return regInnings*3;
  var whole=Math.floor(n), frac=Math.round((n-whole)*10);
  if(frac>2) frac=0;
  return whole*3+frac;
}

function outsToInnings(outs) {
  var whole=Math.floor(outs/3), rem=outs%3;
  return rem ? whole+"."+rem : String(whole);
}

// A fraction {n,d}. d === 0 means "no value yet"; it ranks below any real value.
function cmpLower(x, y) {   // negative if x ranks higher (lower value is better)
  if(x.d===0&&y.d===0) return 0;
  if(x.d===0) return 1;
  if(y.d===0) return -1;
  return x.n*y.d - y.n*x.d;
}
function cmpHigher(x, y) {  // negative if x ranks higher (higher value is better)
  if(x.d===0&&y.d===0) return 0;
  if(x.d===0) return 1;
  if(y.d===0) return -1;
  return y.n*x.d - x.n*y.d;
}

function pointsPct(s) { return {n:s.pts, d:2*s.gp}; }
function raPerInning(s) { return {n:s.ra*3, d:s.defOuts}; }        // runs per inning (outs/3)
function tqb(s) {
  // rs/ib - ra/id with ib, id in outs; the x3 cancels in comparisons but keeps display right
  if(s.batOuts===0||s.defOuts===0) return {n:0, d:0};
  return {n:3*(s.rs*s.defOuts - s.ra*s.batOuts), d:s.batOuts*s.defOuts};
}
function fracValue(f) { return f.d===0 ? null : f.n/f.d; }

// teamNames: array of unique names.
// games: [{home, away, hr, ar, homeInn, awayInn, noResult}]
//   homeInn / awayInn = innings BATTED by each team (blank = regulation).
// system: "LL" (default), "PCT" or "BQ".
// Returns {rows:[...], counted, excluded}
function computeLadder(teamNames, games, regInnings, system) {
  system = (system==="PCT"||system==="BQ") ? system : "LL";
  var stats={}, names=[];
  teamNames.forEach(function(n){
    if(stats[n]) return;
    stats[n]={team:n,gp:0,w:0,l:0,d:0,pts:0,rs:0,ra:0,defOuts:0,batOuts:0};
    names.push(n);
  });

  var valid=[], excluded=0;
  games.forEach(function(g){
    if(!stats[g.home]||!stats[g.away]||g.home===g.away) return;
    if(g.noResult){ excluded++; return; }
    var homeBat=inningsToOuts(g.homeInn, regInnings);
    var awayBat=inningsToOuts(g.awayInn, regInnings);
    var homeDef, awayDef;
    if(system==="LL"){
      // LL: every game counts as regulation innings, or more for extra innings
      var gameOuts=Math.max(regInnings*3, homeBat, awayBat);
      homeDef=awayDef=homeBat=awayBat=gameOuts;
    } else {
      homeDef=awayBat; awayDef=homeBat;
    }
    var game={home:g.home, away:g.away, hr:g.hr, ar:g.ar, homeDef:homeDef, awayDef:awayDef};
    valid.push(game);
    addResult(stats[g.home], game.hr, game.ar, homeDef, homeBat);
    addResult(stats[g.away], game.ar, game.hr, awayDef, awayBat);
  });

  var ordered = system==="PCT" ? rankByPercentage(names, stats)
              : system==="BQ"  ? rankQueensland(names, stats, valid, excluded>0)
              : rankLittleLeague(names, stats, valid);
  var rows=ordered.map(function(o,i){
    var s=stats[o.team];
    return {
      pos:i+1, team:s.team, gp:s.gp, w:s.w, l:s.l, d:s.d, pts:s.pts,
      rs:s.rs, ra:s.ra, defOuts:s.defOuts, batOuts:s.batOuts,
      pct: s.gp ? 100*s.pts/(2*s.gp) : null,
      raRate: fracValue(raPerInning(s)),
      tqb: fracValue(tqb(s)),
      note:o.note, unresolved:o.unresolved,
    };
  });
  return {rows:rows, counted:valid.length, excluded:excluded};
}

function addResult(s, scored, allowed, defOuts, batOuts) {
  s.gp++; s.rs+=scored; s.ra+=allowed; s.defOuts+=defOuts; s.batOuts+=batOuts;
  if(scored>allowed){ s.w++; s.pts+=2; }
  else if(scored<allowed){ s.l++; }
  else { s.d++; s.pts+=1; }
}

// ── Points % rule set ─────────────────────────────────────────────────────────

function rankByPercentage(names, stats) {
  var criteria=[
    function(a,b){ return cmpHigher(pointsPct(a), pointsPct(b)); },
    function(a,b){ return cmpLower(raPerInning(a), raPerInning(b)); },
    function(a,b){ return cmpHigher(tqb(a), tqb(b)); },
  ];
  var labels=["", NOTE_PCT_RA, NOTE_PCT_TQB];
  function firstDiff(a,b){
    for(var i=0;i<criteria.length;i++){ if(criteria[i](a,b)!==0) return i; }
    return criteria.length;
  }

  var sorted=names.slice().sort(function(x,y){
    var a=stats[x], b=stats[y];
    for(var i=0;i<criteria.length;i++){ var c=criteria[i](a,b); if(c!==0) return c; }
    return 0; // stable: entry order stands in for the coin toss until it is held
  });

  return sorted.map(function(t){
    var s=stats[t];
    if(s.gp===0) return {team:t, note:NOTE_NO_GAMES, unresolved:false};
    // The deepest criterion needed to separate t from any team level with it on points %
    var level=0;
    sorted.forEach(function(u){
      if(u===t) return;
      var d=firstDiff(s, stats[u]);
      if(d>0&&d>level) level=d;
    });
    if(level===criteria.length) return {team:t, note:NOTE_COIN, unresolved:true};
    return {team:t, note:labels[level], unresolved:false};
  });
}

// ── Queensland (BQ) rule set ──────────────────────────────────────────────────

// Points each team earned in the games between the teams in group
function miniLeaguePoints(games, group) {
  var pts={}, played=0;
  group.forEach(function(t){ pts[t]=0; });
  games.forEach(function(g){
    if(!(g.home in pts)||!(g.away in pts)) return;
    played++;
    if(g.hr>g.ar) pts[g.home]+=2;
    else if(g.ar>g.hr) pts[g.away]+=2;
    else { pts[g.home]++; pts[g.away]++; }
  });
  return {pts:pts, played:played};
}

// Total runs t allowed in games against the teams in among (null if none played)
function runsAllowedAgainst(games, t, among) {
  var ra=0, n=0;
  games.forEach(function(g){
    if(g.home===t&&among.indexOf(g.away)>=0){ ra+=g.ar; n++; }
    else if(g.away===t&&among.indexOf(g.home)>=0){ ra+=g.hr; n++; }
  });
  return n ? ra : null;
}

// Split group into ordered levels by key (lower first if asc). Returns [[teams]...]
function splitBy(group, key, asc) {
  var byK={}, ks=[];
  group.forEach(function(t){
    var k=key(t);
    if(!(k in byK)){ byK[k]=[]; ks.push(k); }
    byK[k].push(t);
  });
  ks.sort(function(a,b){ return asc ? a-b : b-a; });
  return ks.map(function(k){ return byK[k]; });
}

// refOrder: every team in provisional ladder order (for "vs highest ranked team")
function orderQueenslandGroup(games, group, refOrder) {
  var out=[];
  function solve(teams, note) {
    if(teams.length===1){ out.push({team:teams[0], note:note, unresolved:false}); return; }
    // 1. Head-to-head
    var h=miniLeaguePoints(games, teams);
    if(h.played){
      var lv=splitBy(teams, function(t){ return h.pts[t]; }, false);
      if(lv.length>1){ lv.forEach(function(l){ solve(l, NOTE_H2H); }); return; }
      // 2. Fewest runs allowed in the games between them
      //    (only when every tied team has played at least one of the others)
      var raV={}, raOk=true;
      teams.forEach(function(t){ raV[t]=runsAllowedAgainst(games, t, teams); if(raV[t]===null) raOk=false; });
      var ra=raOk ? splitBy(teams, function(t){ return raV[t]; }, true) : [teams];
      if(ra.length>1){ solve(ra[0], NOTE_BQ_RA); solve([].concat.apply([], ra.slice(1)), NOTE_BQ_RA); return; }
    }
    // 3. Runs allowed against the highest ranked other team, then the next...
    for(var i=0;i<refOrder.length;i++){
      var ref=refOrder[i];
      if(teams.indexOf(ref)>=0) continue;
      var vals={}, all=true;
      teams.forEach(function(t){ var v=runsAllowedAgainst(games, t, [ref]); if(v===null) all=false; vals[t]=v; });
      if(!all) continue;
      var lv3=splitBy(teams, function(t){ return vals[t]; }, true);
      if(lv3.length>1){
        solve(lv3[0], NOTE_BQ_VS+ref);
        solve([].concat.apply([], lv3.slice(1)), NOTE_BQ_VS+ref);
        return;
      }
    }
    // 4. Nothing separates them
    var none=teams.every(function(t){ return !games.some(function(g){ return g.home===t||g.away===t; }); });
    teams.forEach(function(t){
      out.push(none ? {team:t, note:NOTE_NO_GAMES, unresolved:false} : {team:t, note:NOTE_BQ_UNRES, unresolved:true});
    });
  }
  solve(group, "");
  return out;
}

function rankQueensland(names, stats, games, usePct) {
  // Primary: points, or points % then points when games were abandoned (Women's 32.5)
  function primary(t){
    var s=stats[t];
    return usePct ? [s.gp ? s.pts/(2*s.gp) : -1, s.pts] : [s.pts];
  }
  function levels(){
    var map={}, keys=[];
    names.forEach(function(t){
      var k=JSON.stringify(primary(t));
      if(!map[k]){ map[k]=[]; keys.push(primary(t)); }
      map[k].push(t);
    });
    keys.sort(function(a,b){ for(var i=0;i<a.length;i++){ if(a[i]!==b[i]) return b[i]-a[i]; } return 0; });
    return keys.map(function(k){ return map[JSON.stringify(k)]; });
  }
  function pass(refOrder){
    var out=[];
    levels().forEach(function(group){
      if(group.length===1){ out.push({team:group[0], note:"", unresolved:false}); return; }
      out=out.concat(orderQueenslandGroup(games, group, refOrder));
    });
    return out;
  }
  // Pass 1 ranks on points only to get a provisional order for step 3; pass 2 uses it
  var provisional=pass(levels().reduce(function(a,l){ return a.concat(l); }, []));
  var out=pass(provisional.map(function(o){ return o.team; }));
  if(usePct){
    // Say why teams level on points but split by points % are where they are
    out.forEach(function(o){
      if(o.note||stats[o.team].gp===0) return;
      var s=stats[o.team];
      var samePts=names.some(function(u){ return u!==o.team&&stats[u].pts===s.pts; });
      var samePct=names.some(function(u){ return u!==o.team&&stats[u].gp&&stats[u].pts*s.gp===s.pts*stats[u].gp; });
      if(samePct) o.note=NOTE_BQ_PTS; else if(samePts) o.note=NOTE_BQ_PCT;
    });
  }
  out.forEach(function(o){ if(stats[o.team].gp===0) o.note=NOTE_NO_GAMES; });
  return out;
}

// ── Little League rule set ────────────────────────────────────────────────────

function rankLittleLeague(names, stats, games) {
  var byPts={};
  names.forEach(function(n){
    var p=stats[n].pts;
    (byPts[p]=byPts[p]||[]).push(n);
  });
  var levels=Object.keys(byPts).map(Number).sort(function(a,b){return b-a;});
  var out=[];
  levels.forEach(function(p){
    var group=byPts[p];
    var ordered = group.length===1
      ? [{team:group[0],note:"",unresolved:false}]
      : orderTiedGroup(games, group);
    out=out.concat(ordered);
  });
  return out;
}

// Games played and won by t against u
function headToHead(games, t, u) {
  var played=0, won=0;
  games.forEach(function(g){
    if(g.home===t&&g.away===u){ played++; if(g.hr>g.ar) won++; }
    else if(g.home===u&&g.away===t){ played++; if(g.ar>g.hr) won++; }
  });
  return {played:played, won:won};
}

// The team that beat every other team in the group in every game between them,
// having played each of them the same number of times. null if none.
function findHeadToHeadWinner(games, group) {
  if(group.length<2) return null;
  for(var i=0;i<group.length;i++){
    var t=group[i], count=null, ok=true;
    for(var j=0;j<group.length&&ok;j++){
      if(i===j) continue;
      var r=headToHead(games, t, group[j]);
      if(r.played===0||r.won!==r.played||(count!==null&&r.played!==count)) ok=false;
      count=r.played;
    }
    if(ok) return t;
  }
  return null;
}

// Runs allowed and defensive outs for t. among = null for all pool games,
// or an array of teams to count only games against those teams.
function runsAllowed(games, t, among) {
  var ra=0, outs=0;
  games.forEach(function(g){
    var opp = g.home===t ? g.away : (g.away===t ? g.home : null);
    if(opp===null) return;
    if(among&&among.indexOf(opp)<0) return;
    ra  += g.home===t ? g.ar : g.hr;
    outs+= g.home===t ? g.homeDef : g.awayDef;
  });
  return {n:ra, d:outs};
}

// Teams sharing the lowest ratio
function lowestRatio(teams, ratioOf) {
  var best=[teams[0]], bestR=ratioOf(teams[0]);
  for(var i=1;i<teams.length;i++){
    var r=ratioOf(teams[i]), c=cmpLower(r,bestR);
    if(c<0){ best=[teams[i]]; bestR=r; }
    else if(c===0) best.push(teams[i]);
  }
  return {teams:best, ratio:bestR};
}

// Order a group of teams level on points. Returns [{team,note,unresolved}]
function orderTiedGroup(games, group) {
  var out=[], remaining=group.slice(), useH2H=true, lastNote=NOTE_RA;

  function take(team, note, unresolved) {
    out.push({team:team, note:note, unresolved:!!unresolved});
    remaining.splice(remaining.indexOf(team),1);
    if(!unresolved) lastNote=note;
  }

  while(remaining.length){
    // Last team standing is placed by whatever separated the team above it
    if(remaining.length===1){ take(remaining[0], lastNote); break; }

    if(useH2H){
      var w=findHeadToHeadWinner(games, remaining);
      if(w){ take(w, NOTE_H2H); continue; }
      useH2H=false; // from here on, RA ratio decides all remaining places
    }

    var level=lowestRatio(remaining, function(t){ return runsAllowed(games,t,null); });
    if(level.teams.length===1){ take(level.teams[0], NOTE_RA); continue; }

    if(level.ratio.d===0){
      // Nobody left has played: nothing to separate them on yet
      level.teams.forEach(function(t){ take(t, NOTE_NO_GAMES); });
      continue;
    }

    var w2=findHeadToHeadWinner(games, level.teams);
    if(w2){ take(w2, NOTE_H2H_RA); continue; }

    var inner=lowestRatio(level.teams, function(t){ return runsAllowed(games,t,level.teams); });
    if(inner.teams.length===1){ take(inner.teams[0], NOTE_RA_AMONG); continue; }

    inner.teams.forEach(function(t){ take(t, NOTE_UNRESOLVED, true); });
  }
  return out;
}

// ── Sheet I/O ─────────────────────────────────────────────────────────────────

function readConfig(ss) {
  var sh=ss.getSheetByName(CONFIG_SHEET);
  if(!sh) throw new Error("This is not a tournament tracker sheet (no "+CONFIG_SHEET+" tab).");
  return JSON.parse(sh.getRange(1,1).getValue());
}

function writeConfig(ss, cfg) {
  ss.getSheetByName(CONFIG_SHEET).getRange(1,1).setValue(JSON.stringify(cfg));
}

function toRuns(v) {
  if(v===""||v===null||v===undefined) return null;
  var n=Number(v);
  return (isFinite(n)&&n>=0) ? n : null;
}

// Complete rows only: both teams and both scores present (or marked No result)
function readResults(ss) {
  var sh=ss.getSheetByName(RESULTS_SHEET);
  var games=[];
  if(!sh) return games;
  var last=sh.getLastRow();
  if(last<RESULTS_FIRST_ROW) return games;
  // First-version Results tabs have 8 columns: one "Innings (extra only)"
  // column for both teams, then Check. No "No Result" column.
  var header=sh.getRange(3,1,1,RESULTS_COLS).getValues()[0];
  var legacy=String(header[7]).trim()==="Check";
  var vals=sh.getRange(RESULTS_FIRST_ROW,1,last-RESULTS_FIRST_ROW+1,RESULTS_COLS).getValues();
  vals.forEach(function(r){
    var home=String(r[2]).trim(), away=String(r[4]).trim();
    var noResult=!legacy&&(r[8]===true);
    var hr=toRuns(r[3]), ar=toRuns(r[5]);
    if(!home||!away) return;
    if(!noResult&&(hr===null||ar===null)) return;
    games.push({home:home, away:away, hr:hr||0, ar:ar||0,
                homeInn:r[6], awayInn:legacy ? r[6] : r[7], noResult:noResult});
  });
  return games;
}

function expectedPoolGames(teams) {
  var total=0;
  teams.forEach(function(t){ (t.days||[]).forEach(function(d){ total+=Number(d.games)||0; }); });
  return Math.ceil(total/2);
}

// autoUpdate: true when called from the edit trigger (so it is on); otherwise checked
function updateLadder(ss, autoUpdate) {
  var cfg=readConfig(ss);
  var reg=getRegulationInnings(cfg.division, cfg.womensDiv);
  var system=storedLadderSystem(cfg);
  var teamNames=(cfg.teams||[]).map(function(t){ return t.name; });
  var games=readResults(ss);
  var ladder=computeLadder(teamNames, games, reg, system);
  if(autoUpdate===undefined) autoUpdate=hasLadderTrigger(ss);
  writeLadder(ss.getSheetByName(LADDER_SHEET), ladder, cfg, reg, system, games.length, autoUpdate);
}

// ── Results sheet ─────────────────────────────────────────────────────────────

function resultsHelpText(system, reg) {
  var common="Enter POOL PLAY games only (not finals). The Ladder updates automatically. "+
    "No result: tick for a game abandoned without an official result - it is left out of the ladder entirely. ";
  if(system==="BQ"){
    return common+
      "Runs: use the official result. In a timed game the score reverts to the last completed inning. "+
      "Innings are not used by the QLD ranking - leave them blank.";
  }
  if(system==="PCT"){
    return common+
      "Runs: use the runs in the official result. "+
      "Innings batted: leave blank if the team batted the full "+reg+" innings; otherwise enter its COMPLETED turns at bat "+
      "(e.g. "+(reg-1)+" if the home team did not bat in the last inning). A turn ended by the run cap counts as one; "+
      "leave out a partial turn (whole numbers only). "+
      "When a timed result reverts to the last completed inning, use only the runs and innings up to that point.";
  }
  return common+
    "Innings: leave blank unless the game went to extra innings - every game counts as "+reg+
    " innings for the runs-allowed ratio. Forfeit: enter the score the Tournament Committee awards (usually "+reg+"-0).";
}

function buildResultsSheet(sh, cfg, minRows) {
  var FONT="Open Sans", HB="#1a3a5c", H3="#4a90c4", WHITE="#ffffff", PALE="#f0f4f8";
  var teamNames=cfg.teams.map(function(t){ return t.name; });
  var reg=getRegulationInnings(cfg.division, cfg.womensDiv);
  var system=getLadderSystem(cfg);
  var days=(cfg.teams[0]&&cfg.teams[0].days)||[];
  var dayLabels=days.map(function(d,i){ return "Day "+(i+1)+" - "+d.label; });
  var numRows=Math.max(10, expectedPoolGames(cfg.teams)+5, minRows||0);
  var first=RESULTS_FIRST_ROW, C=RESULTS_COLS;
  var innHeader = system==="PCT" ? "Inn Batted" : system==="BQ" ? "Inn (not used)" : "Inn (extra only)";

  sh.clear();

  sh.getRange(1,1,1,C).merge().setValue("📝 Pool Play Results - "+cfg.tournamentName+" ("+divisionLabel(cfg.division, cfg.womensDiv)+")")
    .setBackground(HB).setFontColor("#c8a84b").setFontFamily(FONT).setFontSize(12)
    .setFontWeight("bold").setVerticalAlignment("middle");
  sh.getRange(2,1,1,C).merge().setValue(resultsHelpText(system, reg))
    .setBackground(PALE).setFontColor(HB).setFontFamily(FONT).setFontSize(9)
    .setWrap(true).setVerticalAlignment("middle");
  sh.getRange(3,1,1,C).setValues([["Game","Day","Home Team","Runs","Away Team","Runs",
      "Home "+innHeader,"Away "+innHeader,"No Result","Check"]])
    .setBackground(H3).setFontColor(WHITE).setFontFamily(FONT).setFontSize(10)
    .setFontWeight("bold").setHorizontalAlignment("center").setVerticalAlignment("middle").setWrap(true);

  var nums=[], checks=[];
  var innMsg = system==="PCT" ? '"⚠️ Innings: whole completed innings only"' : '"⚠️ Innings: use .1 / .2 for outs"';
  for(var i=0;i<numRows;i++){
    var R=first+i;
    nums.push([i+1]);
    var badInn = system==="PCT"
      ? function(col){ return 'AND('+col+R+'<>"",'+col+R+'<>INT('+col+R+'))'; }
      : function(col){ return 'AND('+col+R+'<>"",ROUND('+col+R+'*10)-10*INT('+col+R+')>2)'; };
    checks.push(['=IF(I'+R+'=TRUE,"⊘ No result",IF(COUNTA(C'+R+':F'+R+')=0,"",'+
      'IF(OR(C'+R+'="",D'+R+'="",E'+R+'="",F'+R+'=""),"⚠️ Incomplete",'+
      'IF(C'+R+'=E'+R+',"⚠️ Same team",'+
      'IF(OR('+badInn("G")+','+badInn("H")+'),'+innMsg+',"✓")))))']);
  }
  var body=sh.getRange(first,1,numRows,C);
  body.setFontFamily(FONT).setFontSize(10).setHorizontalAlignment("center").setVerticalAlignment("middle");
  sh.getRange(first,1,numRows,1).setValues(nums).setFontColor("#888888");
  sh.getRange(first,C,numRows,1).setFormulas(checks);
  sh.getRange(first,3,numRows,1).setHorizontalAlignment("left");
  sh.getRange(first,5,numRows,1).setHorizontalAlignment("left");
  sh.getRange(first,9,numRows,1).insertCheckboxes();
  for(var j=0;j<numRows;j+=2) sh.getRange(first+j,1,1,C).setBackground("#f5f5f5");

  // Validation
  if(dayLabels.length){
    sh.getRange(first,2,numRows,1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(dayLabels,true).setAllowInvalid(true).build());
  }
  var teamRule=SpreadsheetApp.newDataValidation().requireValueInList(teamNames,true)
    .setAllowInvalid(false).setHelpText("Pick a team from the list.").build();
  sh.getRange(first,3,numRows,1).setDataValidation(teamRule);
  sh.getRange(first,5,numRows,1).setDataValidation(teamRule);
  var runsRule=SpreadsheetApp.newDataValidation().requireNumberBetween(0,99)
    .setAllowInvalid(false).setHelpText("Runs that count in the official result (0 or more).").build();
  sh.getRange(first,4,numRows,1).setDataValidation(runsRule);
  sh.getRange(first,6,numRows,1).setDataValidation(runsRule);
  var innRule = system==="PCT"
    ? SpreadsheetApp.newDataValidation().requireNumberBetween(0,30).setAllowInvalid(false)
        .setHelpText("Completed turns at bat in the official result. Blank = full "+reg+". A run-cap turn counts as one; leave out a partial turn.").build()
    : system==="BQ"
    ? SpreadsheetApp.newDataValidation().requireNumberBetween(0,30).setAllowInvalid(false)
        .setHelpText("Not used by the QLD ranking. Leave blank.").build()
    : SpreadsheetApp.newDataValidation().requireNumberBetween(reg+1,30).setAllowInvalid(false)
        .setHelpText("Only for extra innings (more than "+reg+"). Leave blank for regulation or shortened games.").build();
  sh.getRange(first,7,numRows,2).setDataValidation(innRule);

  var checkRange=sh.getRange(first,C,numRows,1);
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith("⚠️")
      .setBackground("#ffcccc").setFontColor("#cc0000").setRanges([checkRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("✓")
      .setBackground("#c8f0c8").setFontColor("#1a7a1a").setRanges([checkRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextStartsWith("⊘")
      .setBackground("#e8e8e8").setFontColor("#666666").setRanges([checkRange]).build(),
  ]);

  sh.getRange(3,1,numRows+1,C).setBorder(true,true,true,true,true,true,"#cccccc",SpreadsheetApp.BorderStyle.SOLID);
  [50,140,170,55,170,55,80,80,70,150].forEach(function(w,i){ sh.setColumnWidth(i+1,w); });
  sh.setRowHeight(1,32); sh.setRowHeight(2,system==="PCT"?70:44); sh.setRowHeight(3,40);
  sh.setFrozenRows(3);
}

// ── Ladder sheet ──────────────────────────────────────────────────────────────

function ladderColumns(system) {
  function n(v,dp){ return v===null ? "-" : v; }
  var cols=[
    {h:"Pos",  w:45,  v:function(r){ return r.pos; }},
    {h:"Team", w:180, v:function(r){ return r.team; }, left:true, bold:true},
    {h:"GP",   w:40,  v:function(r){ return r.gp; }},
    {h:"W",    w:40,  v:function(r){ return r.w; }},
    {h:"L",    w:40,  v:function(r){ return r.l; }},
    {h:"D",    w:40,  v:function(r){ return r.d; }},
    {h:"Pts",  w:45,  v:function(r){ return r.pts; }, bold:system!=="PCT"},
  ];
  if(system==="BQ"){
    cols.push({h:"Pts %", w:60, v:function(r){ return n(r.pct); }, fmt:"0.0"});
    cols.push({h:"RS",    w:45, v:function(r){ return r.rs; }});
    cols.push({h:"RA",    w:45, v:function(r){ return r.ra; }});
  } else if(system==="PCT"){
    cols.push({h:"Pts %",   w:60, v:function(r){ return n(r.pct); }, fmt:"0.0", bold:true});
    cols.push({h:"RS",      w:45, v:function(r){ return r.rs; }});
    cols.push({h:"RA",      w:45, v:function(r){ return r.ra; }});
    cols.push({h:"Inn Bat", w:60, v:function(r){ return outsToInnings(r.batOuts); }});
    cols.push({h:"Inn Def", w:60, v:function(r){ return outsToInnings(r.defOuts); }});
    cols.push({h:"RA / Inn",w:70, v:function(r){ return n(r.raRate); }, fmt:"0.0000"});
    cols.push({h:"TQB",     w:70, v:function(r){ return n(r.tqb); }, fmt:"0.0000"});
  } else {
    cols.push({h:"RS",       w:45, v:function(r){ return r.rs; }});
    cols.push({h:"RA",       w:45, v:function(r){ return r.ra; }});
    cols.push({h:"Def Inn",  w:60, v:function(r){ return outsToInnings(r.defOuts); }});
    cols.push({h:"RA Ratio", w:70, v:function(r){ return n(r.raRate); }, fmt:"0.0000"});
  }
  cols.push({h:"Tiebreak", w:250, v:function(r){ return r.note; }, left:true, note:true});
  return cols;
}

function ladderInfoText(system, reg) {
  if(system==="BQ"){
    return "QLD State Titles (BQ Technical Norms)   ·   Win 2 · Draw 1 · Loss 0 · Abandoned 0   ·   "+
      "Ties: head-to-head, then fewest runs allowed between the tied teams, then vs the highest-ranked teams";
  }
  if(system==="PCT"){
    return "Win 2 · Draw 1 · Loss 0   ·   Points % = points ÷ (2 × games with an official result)   ·   "+
      "Ties: runs allowed per inning defended, then TQB, then coin toss";
  }
  return "Win 2 · Draw 1 · Loss 0   ·   Ties: head-to-head, then RA ratio = runs allowed ÷ defensive innings ("+
    reg+" per game, more for extra innings)";
}

// autoUpdate: true / false / null (unknown)
function writeLadder(sh, ladder, cfg, reg, system, entered, autoUpdate) {
  var FONT="Open Sans", HB="#1a3a5c", H3="#4a90c4", WHITE="#ffffff", PALE="#f0f4f8";
  var QUAL="#fff4d6", GOLD="#c8a84b";
  var cols=ladderColumns(system), C=cols.length;
  var rows=ladder.rows;
  var finals=Math.max(0, Math.min(Number(cfg.finalsTeams)||0, rows.length));
  var expected=expectedPoolGames(cfg.teams||[]);

  var maxR=sh.getMaxRows(), maxC=sh.getMaxColumns();
  sh.getRange(1,1,maxR,maxC).breakApart();
  sh.clear();
  sh.setConditionalFormatRules([]);

  var stamp=Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "d MMM yyyy h:mm a");
  sh.getRange(1,1,1,C).merge().setValue("🏆 "+cfg.tournamentName+" ("+divisionLabel(cfg.division, cfg.womensDiv)+") - Pool Play Ladder")
    .setBackground(HB).setFontColor(GOLD).setFontFamily(FONT).setFontSize(13)
    .setFontWeight("bold").setVerticalAlignment("middle");
  var progress="Games entered: "+entered+" of "+expected+
    (ladder.excluded ? " ("+ladder.excluded+" with no result, excluded)" : "")+"   ·   Updated "+stamp;
  sh.getRange(2,1,1,C).merge().setValue(ladderInfoText(system, reg)+"\n"+progress)
    .setBackground(PALE).setFontColor(HB).setFontFamily(FONT).setFontSize(9)
    .setWrap(true).setVerticalAlignment("middle");

  sh.getRange(3,1,1,C).setValues([cols.map(function(c){ return c.h; })])
    .setBackground(H3).setFontColor(WHITE).setFontFamily(FONT).setFontSize(10)
    .setFontWeight("bold").setHorizontalAlignment("center");

  if(rows.length){
    var vals=rows.map(function(r){ return cols.map(function(c){ return c.v(r); }); });
    sh.getRange(4,1,rows.length,C).setValues(vals).setFontFamily(FONT).setFontSize(10)
      .setHorizontalAlignment("center").setVerticalAlignment("middle");
    cols.forEach(function(c,ci){
      var rng=sh.getRange(4,ci+1,rows.length,1);
      if(c.left) rng.setHorizontalAlignment("left");
      if(c.bold) rng.setFontWeight("bold");
      if(c.fmt)  rng.setNumberFormat(c.fmt);
      if(c.note) rng.setFontSize(9).setFontColor("#555555");
    });
    rows.forEach(function(r,i){
      var bg = i<finals ? QUAL : (i%2===0 ? WHITE : "#f5f5f5");
      sh.getRange(4+i,1,1,C).setBackground(bg);
      if(r.unresolved) sh.getRange(4+i,C).setFontColor("#cc0000").setFontWeight("bold");
    });
    if(finals>0&&finals<rows.length){
      sh.getRange(3+finals,1,1,C).setBorder(null,null,true,null,null,null,GOLD,SpreadsheetApp.BorderStyle.SOLID_THICK);
    }
    sh.getRange(3,1,rows.length+1,C).setBorder(true,true,true,true,null,null,HB,SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  }

  // Finals seeding block
  var row=4+rows.length+1;
  sh.getRange(row,1,1,4).merge()
    .setValue(finals>0 ? "FINALS SEEDING - top "+finals+" advance" : "FINALS SEEDING - number of finals teams not set")
    .setBackground(HB).setFontColor(WHITE).setFontFamily(FONT).setFontSize(10).setFontWeight("bold");
  row++;
  for(var s=0;s<finals;s++){
    sh.getRange(row,1).setValue("Seed "+(s+1)).setFontWeight("bold");
    sh.getRange(row,2,1,3).merge().setValue(rows[s].team+(rows[s].unresolved?"  ⚠️":""));
    sh.getRange(row,1,1,4).setBackground(QUAL).setFontFamily(FONT).setFontSize(10);
    row++;
  }
  var unresolvedTop=rows.slice(0, Math.min(rows.length, finals+1)).some(function(r){ return r.unresolved; });
  if(unresolvedTop){
    sh.getRange(row,1,1,C).merge()
      .setValue(system==="PCT"
        ? "⚠️ Teams marked ⚠️ are level on every tiebreaker. Decide their order by coin toss."
        : system==="BQ"
        ? "⚠️ Teams marked ⚠️ are still tied after every BQ tiebreaker. The Tournament Director decides their order."
        : "⚠️ Teams marked ⚠️ are still tied after every tiebreaker. Their order must be decided by the Tournament Committee (playoff, blind draw or coin flip).")
      .setFontColor("#cc0000").setFontFamily(FONT).setFontSize(9).setFontWeight("bold").setWrap(true);
    row++;
  }
  if(autoUpdate!==true){ // off, or cannot be confirmed (no trigger permission)
    sh.getRange(row,1,1,C).merge()
      .setValue("⚠️ Auto-update is OFF for this sheet. Click 🔄 Recalculate ladder below after entering results - it also switches auto-update back on.")
      .setBackground("#ffcccc").setFontColor("#cc0000").setFontFamily(FONT).setFontSize(9).setFontWeight("bold").setWrap(true);
    row++;
  }
  if(entered<expected){
    sh.getRange(row,1,1,C).merge()
      .setValue("Provisional: "+(expected-entered)+" pool game(s) still to be entered.")
      .setFontColor("#7a5000").setFontFamily(FONT).setFontSize(9).setFontStyle("italic");
    row++;
  }
  row++;
  sh.getRange(row,1,1,4).merge()
    .setFormula('=HYPERLINK("'+BRACKETS_URL+'","Little League double-elimination brackets ↗")')
    .setFontFamily(FONT).setFontSize(9);
  var recalc=recalculateLink(cfg);
  if(recalc){
    sh.getRange(row,5,1,4).merge()
      .setFormula('=HYPERLINK("'+recalc+'","🔄 Recalculate ladder")')
      .setFontFamily(FONT).setFontSize(9);
  }

  cols.forEach(function(c,i){ sh.setColumnWidth(i+1,c.w); });
  sh.setRowHeight(1,34); sh.setRowHeight(2,36); sh.setRowHeight(3,26);
  sh.setFrozenRows(3);
}

// ── Instructions section (appended to the Instructions tab) ───────────────────
// write(label, text, bold) / blank() / heading(text) are the Instructions tab helpers.
function writeLadderInstructions(write, blank, heading, division, system, qld, womensDiv) {
  var reg=getRegulationInnings(division, womensDiv);
  heading("LADDER & FINALS SEEDING - "+LADDER_SYSTEMS[system].toUpperCase());
  if(qld&&system!=="BQ"){
    write("QLD State Titles","BQ Technical Norms apply first. For this division they do not change the ranking rules, so the rules below apply.",true);
  }
  write("Entering results","Open the 📝 Results tab and enter each POOL PLAY game: home team, runs, away team, runs. Do not enter finals games. The 🏆 Ladder tab updates automatically within a few seconds.",true);
  write("No result","Tick No Result for a game abandoned without an official result. It is left out of the ladder and the tiebreakers.",true);
  if(system==="BQ"){
    write("Points","Win 2 · Draw 1 · Loss 0. No points for an abandoned game. Teams are ranked on points (BQ Women's norms 31-32, Youth norms 29.2).",true);
    write("Abandoned games","If any pool game is abandoned (No Result ticked), teams are ranked on points % first (points ÷ points possible from games with a result), then on points.",true);
    write("Tiebreaker 1 - Head-to-head","Points earned in the games between the tied teams only. If this splits the teams, each smaller group that is still tied starts again at this step.",true);
    write("Tiebreaker 2 - Runs allowed between tied teams","Fewest runs allowed in the games between the tied teams ranks higher. The remaining teams go back to head-to-head.",true);
    write("Tiebreaker 3 - Runs allowed vs top teams","Fewest runs allowed against the highest-ranked other team, then the next highest, and so on. The remaining teams go back to head-to-head. The final two teams are decided by head-to-head.",true);
    write("Still tied","Marked ⚠️ on the Ladder. The Tournament Director decides.",true);
    write("Runs","Use the official result. In a timed game the score reverts to the last completed inning; a tie at that point is a tied game. Innings are not needed.",true);
  } else if(system==="PCT"){
    write("Points","Win 2 · Draw 1 · Loss 0.\nPoints % = points earned ÷ (2 × pool games with an official result) × 100.\nExample: a 4-1 record earns 8 of 10 possible points (80%). A 4-2 record earns 8 of 12 (66.7%).",true);
    write("1. Points %","Highest percentage ranks first.",true);
    write("2. Runs allowed per inning defended","If tied: total runs allowed ÷ total innings defended. The lower result ranks higher.",true);
    write("3. TQB (Team Quality Balance)","If still tied: runs scored ÷ innings batted, minus runs allowed ÷ innings defended. The higher result ranks higher.",true);
    write("4. Coin toss","If still tied, decide the order by coin toss. Marked ⚠️ on the Ladder.",true);
    write("Head-to-head","Not used, because some teams do not meet in pool play.",true);
    write("Runs and innings","Use the runs in the official result. Enter innings batted for each team as completed turns at bat; leave blank for the full "+reg+" innings.\nA turn ended by the run cap counts as one inning. Leave out a partial turn (whole numbers only).\nIf the home team does not bat in the last inning, enter "+(reg-1)+" for the home team.\nWhen a timed result reverts to the last completed inning, use only the runs and innings up to that point.",true);
  } else {
    write("Points","Win 2 · Draw 1 · Loss 0. Teams are ranked on points.",true);
    write("Tiebreaker 1 - Head-to-head","A tied team advances only if it beat EVERY other team in the tie, in EVERY pool game between them, AND played each of them an equal number of times. The remaining tied teams then go back to this step.",true);
    write("Tiebreaker 2 - Runs-allowed ratio","When head-to-head cannot separate the teams: total runs allowed in all pool games ÷ defensive innings ("+reg+" per game, or more for extra innings). Lowest ratio advances, and each next place is decided the same way.\nExample: 8 runs allowed in 4 games = 8 ÷ "+(reg*4)+" = "+(8/(reg*4)).toFixed(4)+".",true);
    write("Tiebreaker 3 - Still level on RA ratio","Head-to-head between those teams. If that cannot be used, the RA ratio is recalculated using only games between those teams. This advances ONE team, then the rest go back to the all-games RA ratio.",true);
    write("Still tied","Marked ⚠️ on the Ladder. The Tournament Committee decides (playoff, blind draw or coin flip).",true);
    write("Forfeits","Usually recorded as "+reg+"-0, but only the Tournament Committee can decree a forfeit.",true);
  }
  write("Finals","The top teams (as set for this tracker) are highlighted and listed as seeds.",true);
  write("Not updating?","Click 🔄 Recalculate ladder at the bottom of the Ladder tab.",true);
  blank();
}

// ── Auto-update trigger ───────────────────────────────────────────────────────
// The generated spreadsheet has no bound script, so this standalone script
// installs an edit trigger on it. Apps Script allows 20 triggers per user per
// script, so the oldest ladder trigger is removed when the limit is near.

// true / false, or null if the script is not allowed to read triggers
function hasLadderTrigger(ss) {
  try {
    var id=ss.getId();
    return ScriptApp.getProjectTriggers().some(function(t){
      return t.getHandlerFunction()===LADDER_HANDLER && t.getTriggerSourceId()===id;
    });
  } catch(e) {
    return null;
  }
}

// Install the edit trigger unless this sheet already has one. Throws a clear
// error when the script has not been given permission to manage triggers.
function ensureLadderTrigger(ss) {
  var has;
  try { has=hasLadderTrigger(ss); } catch(e) { has=null; }
  if(has) return true;
  try {
    installLadderTrigger(ss);
  } catch(e) {
    throw new Error("Auto-update could not be switched on: the script needs permission to manage triggers. "+
      "In the Apps Script editor, choose the function authorizeTriggers, click Run and allow access. ("+e.message+")");
  }
  return true;
}

function installLadderTrigger(ss) {
  var props=PropertiesService.getScriptProperties();
  var all=ScriptApp.getProjectTriggers();
  if(all.length>=19){
    var ladderTriggers=all.filter(function(t){ return t.getHandlerFunction()===LADDER_HANDLER; });
    ladderTriggers.sort(function(a,b){
      return Number(props.getProperty("ladderTrigger_"+a.getUniqueId())||0)
           - Number(props.getProperty("ladderTrigger_"+b.getUniqueId())||0);
    });
    var excess=all.length-18;
    ladderTriggers.slice(0,excess).forEach(function(t){
      props.deleteProperty("ladderTrigger_"+t.getUniqueId());
      ScriptApp.deleteTrigger(t);
    });
  }
  var trig=ScriptApp.newTrigger(LADDER_HANDLER).forSpreadsheet(ss).onEdit().create();
  props.setProperty("ladderTrigger_"+trig.getUniqueId(), String(Date.now()));
}

function onLadderEdit(e) {
  if(!e||!e.range) return;
  if(e.range.getSheet().getName()!==RESULTS_SHEET) return;
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(30000)) return;
  try { updateLadder(e.source, true); }
  finally { lock.releaseLock(); }
}

// ── Recalculate link ──────────────────────────────────────────────────────────
// The link goes through the web form's site (cfg.siteUrl + /api/ladder), which
// always calls the CURRENT Apps Script deployment, so a redeploy cannot break
// it. Trackers made before that fall back to the Apps Script address.
function cleanSiteUrl(u) {
  u=String(u||"").replace(/\/+$/,"");
  return /^https:\/\/[a-z0-9.-]+$/i.test(u) ? u : "";
}

function recalculateLink(cfg) {
  var id=String(cfg.spreadsheetId||"");
  if(!/^[a-zA-Z0-9_-]+$/.test(id)) return "";
  var site=cleanSiteUrl(cfg.siteUrl);
  if(site) return site+"/api/ladder?id="+id;
  var app=String(cfg.webAppUrl||"");
  return /^https:\/\/script\.google\.com\/[^"\s]+$/.test(app) ? app+"?action=ladder&id="+id : "";
}

// Store the web form's address and redraw the link, if it changed
function syncSiteUrl(ss, siteUrl) {
  var site=cleanSiteUrl(siteUrl);
  if(!site) return;
  var cfg=readConfig(ss);
  if(cfg.siteUrl===site) return;
  cfg.siteUrl=site;
  if(!cfg.spreadsheetId) cfg.spreadsheetId=ss.getId();
  writeConfig(ss, cfg);
  if(ss.getSheetByName(LADDER_SHEET)) updateLadder(ss);
}

// Recalculate, switching auto-update back on if it is off. Returns {autoUpdate, autoError}
function recalculateLadder(ss) {
  if(!ss.getSheetByName(CONFIG_SHEET)||!ss.getSheetByName(LADDER_SHEET)) throw new Error("Not a tournament tracker with a ladder.");
  var auto=true, autoError="";
  try { ensureLadderTrigger(ss); } catch(e) { auto=false; autoError=e.message; }
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try { updateLadder(ss, auto ? true : undefined); } finally { lock.releaseLock(); }
  return { autoUpdate:auto, autoError:autoError };
}

// "recalculate" action, called by the web form's /api/ladder link
function recalculateFromSite(data) {
  var ss=openTracker(data.sheetUrl);
  var site=cleanSiteUrl(data.siteUrl);
  if(site){
    var cfg=readConfig(ss);
    if(cfg.siteUrl!==site){ cfg.siteUrl=site; if(!cfg.spreadsheetId) cfg.spreadsheetId=ss.getId(); writeConfig(ss,cfg); }
  }
  return recalculateLadder(ss);
}

// Manual refresh via the old "Recalculate ladder" link (doGet ?action=ladder&id=...)
function refreshLadderPage(id) {
  var msg;
  try {
    var ss=SpreadsheetApp.openById(id);
    if(!ss.getSheetByName(CONFIG_SHEET)||!ss.getSheetByName(LADDER_SHEET)) throw new Error("Not a tournament tracker.");
    // Repair auto-update if it is off, then recalculate
    var r=recalculateLadder(ss);
    var autoMsg=r.autoUpdate ? "Auto-update is on." : "⚠️ "+r.autoError;
    msg="✅ Ladder updated. "+autoMsg+" You can close this tab and return to your spreadsheet.";
  } catch(err) {
    msg="❌ Could not update the ladder: "+err.message;
  }
  return HtmlService.createHtmlOutput(
    '<div style="font-family:Georgia,serif;padding:40px;text-align:center;font-size:18px">'+
    msg.replace(/</g,"&lt;")+'</div>').setTitle("Ladder");
}

// ════════ ExistingSheets.gs ════════

// ═══════════════════════════════════════════════════════════════════════
// Tools for sheets that have already been created (called from doPost):
//   listTeams  - read a tracker's teams so the web form can offer them
//   addPlayers - add players to a team tab with full STATUS formulas,
//                colour rules and borders, as if they had been there from the start
//   addLadder  - add the Results + Ladder tabs to a tracker created before
//                the ladder existed
//   setFinalsTeams - change how many teams advance to finals
//   setLadderSystem - change the ladder rules, keeping the results entered
//   applyDefaultAges - rebuild every player's STATUS formulas and colour rules
//                      with the current rules (keeps pitching data and overrides)
//   setPlayerDob   - add or fix a player's date of birth and rebuild their
//                    STATUS formulas for the new age
//   renameTeam     - rename a team: its tab, the stored setup, every Results
//                    row, the Results dropdowns and the Ladder
//   setGamesPerDay - change how many games a team plays each day; rebuilds the
//                    tab with every pitch count, catching and DO entry kept
// ═══════════════════════════════════════════════════════════════════════

var TEAM_FIRST_ROW   = 4;
var TEAM_ROSTER_COLS = 3;

// The Google account this script runs as. A copy of a tracker must be shared
// with it (Editor) before the tools and the ladder's auto-update can use it.
function trackerAccountEmail() {
  try { return Session.getEffectiveUser().getEmail()||""; } catch(e) { return ""; }
}

// Accepts a full Google Sheets link or a bare spreadsheet ID.
// A copy of a tracker (File > Make a copy) still holds the original's ID in its
// config; it is "adopted" here so its Ladder link and auto-update point at itself.
function openTracker(sheetUrl) {
  var s=String(sheetUrl||"").trim();
  var m=s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  var id=m ? m[1] : s;
  if(!/^[a-zA-Z0-9_-]{20,}$/.test(id)) throw new Error("That doesn't look like a Google Sheets link.");
  var ss;
  try { ss=SpreadsheetApp.openById(id); }
  catch(e){ throw new Error("Could not open that sheet. "+shareAsEditorHint()); }
  if(!ss.getSheetByName(CONFIG_SHEET)) throw new Error("That sheet is not a Tournament Participation Tracker.");
  checkCanEdit(ss);
  adoptIfCopy(ss);
  return ss;
}

function adoptIfCopy(ss) {
  var cfg=readConfig(ss), id=ss.getId();
  if(cfg.spreadsheetId===id) return;
  if(cfg.spreadsheetId) cfg.copiedFrom=cfg.spreadsheetId;
  cfg.spreadsheetId=id;
  writeConfig(ss,cfg);
  if(ss.getSheetByName(LADDER_SHEET)) updateLadder(ss); // redraw the Recalculate link
}

function shareAsEditorHint() {
  var acct=trackerAccountEmail();
  return "Share it with "+(acct||"the tracker's Google account")+
    " as Editor (Share button, top right), then click Load again.";
}

// A sheet shared view-only (e.g. "anyone with the link can view") opens fine,
// but Google only rejects the writes when the request ends, as an HTML error
// page. Write one unchanged cell and flush now, so the problem is reported clearly.
function checkCanEdit(ss) {
  try {
    var cell=ss.getSheetByName(CONFIG_SHEET).getRange(1,1);
    cell.setValue(cell.getValue());
    SpreadsheetApp.flush();
  } catch(e) {
    throw new Error("The tracker can see this sheet but cannot edit it. "+shareAsEditorHint());
  }
}

// Players on a team tab = rows from row 4 down to the last row with a name or number
function countRosterRows(sh) {
  var last=sh.getLastRow();
  if(last<TEAM_FIRST_ROW) return 0;
  var vals=sh.getRange(TEAM_FIRST_ROW,1,last-TEAM_FIRST_ROW+1,TEAM_ROSTER_COLS).getValues();
  for(var i=vals.length-1;i>=0;i--){
    if(vals[i].some(function(v){ return String(v).trim()!==""; })) return i+1;
  }
  return 0;
}

// [{row, surname, firstName, number, dob}] for every roster row on a team tab
function readRoster(sh) {
  var n=countRosterRows(sh);
  if(!n) return [];
  var vals=sh.getRange(TEAM_FIRST_ROW,1,n,TEAM_ROSTER_COLS).getDisplayValues();
  var notes=sh.getRange(TEAM_FIRST_ROW,1,n,1).getNotes();
  return vals.map(function(v,i){
    var m=String(notes[i][0]||"").match(/DOB:(\d{4}-\d{2}-\d{2})/);
    return { row:TEAM_FIRST_ROW+i, surname:v[0], firstName:v[1], number:v[2], dob:m ? m[1] : "" };
  });
}

// Redraw a team tab's colour rules (the catching column follows each player's age)
function refreshTeamFormatting(sh, team, cfg) {
  var n=countRosterRows(sh);
  if(!n) return;
  var cols=getGameColumns(cfg.division);
  applyConditionalFormatting(sh,buildGameList(team.days||[]),cols,TEAM_ROSTER_COLS,cols.length,TEAM_FIRST_ROW,n,cfg.division,
    rosterCatchModes(sh,TEAM_FIRST_ROW,n,cfg.division,cfg.startDate,!!cfg.qldNorms,cfg.womensDiv||null));
  protectTeamSheet(sh,buildGameList(team.days||[]),cols,n);
}

function findTeam(cfg, name) {
  for(var i=0;i<(cfg.teams||[]).length;i++){ if(cfg.teams[i].name===name) return cfg.teams[i]; }
  return null;
}

// ── listTeams ─────────────────────────────────────────────────────────────────
function listTrackerTeams(data) {
  var ss=openTracker(data.sheetUrl);
  // Auto-update is on by default: loading a tracker switches it on if it is off
  // (e.g. a copy, or a sheet made before the trigger permission was granted).
  var autoError="";
  if(ss.getSheetByName(LADDER_SHEET)&&hasLadderTrigger(ss)!==true){
    try { ensureLadderTrigger(ss); updateLadder(ss, true); }
    catch(e) { autoError=e.message; }
  }
  var cfg=readConfig(ss);
  return {
    tournamentName: cfg.tournamentName,
    division:       cfg.division,
    divisionLabel:  divisionLabel(cfg.division, cfg.womensDiv),
    qldNorms:       !!cfg.qldNorms,
    maxPlayers:     getMaxPlayers(cfg.division, cfg.qldNorms),
    hasLadder:      !!ss.getSheetByName(LADDER_SHEET),
    ladderSystem:   ss.getSheetByName(LADDER_SHEET) ? storedLadderSystem(cfg) : getDefaultLadderSystem(cfg.division, cfg.qldNorms),
    autoUpdate:     ss.getSheetByName(LADDER_SHEET) ? hasLadderTrigger(ss) : null,
    autoUpdateError: autoError,
    finalsTeams:    Number(cfg.finalsTeams)||0,
    teams: (cfg.teams||[]).map(function(t){
      var sh=ss.getSheetByName(t.name);
      return { name:t.name, players: sh ? countRosterRows(sh) : null, roster: sh ? readRoster(sh) : [],
               days:(t.days||[]).map(function(d){ return { label:d.label, games:Number(d.games)||0 }; }) };
    }),
  };
}

// ── addPlayers ────────────────────────────────────────────────────────────────
function addPlayersToSheet(data) {
  var ss=openTracker(data.sheetUrl);
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    var division=cfg.division;
    var team=findTeam(cfg, data.teamName);
    if(!team) throw new Error('Team "'+data.teamName+'" is not in this tracker.');
    var sh=ss.getSheetByName(team.name);
    if(!sh) throw new Error('The "'+team.name+'" tab is missing. If it was renamed, change the name back and try again.');

    var players=(data.players||[]).map(function(p){
      return { surname:String(p.surname||"").trim(), firstName:String(p.firstName||"").trim(),
               number:String(p.number||"").trim(), dob:String(p.dob||"").trim() };
    }).filter(function(p){ return p.surname||p.firstName; });
    if(!players.length) throw new Error("Enter at least one player's name.");
    players.forEach(function(p){
      if(p.dob&&!/^\d{4}-\d{2}-\d{2}$/.test(p.dob)) throw new Error("Date of birth for "+p.firstName+" "+p.surname+" must be a valid date.");
    });

    var existing=countRosterRows(sh);
    var max=getMaxPlayers(division, cfg.qldNorms);
    if(existing+players.length>max){
      throw new Error(team.name+" has "+existing+" players. Adding "+players.length+
        " would exceed the "+divisionLabel(division, cfg.womensDiv)+" maximum of "+max+".");
    }

    var cols=getGameColumns(division);
    var GAME_COLS=cols.length;
    var games=buildGameList(team.days||[]);
    var totalCols=TEAM_ROSTER_COLS+games.length*GAME_COLS;
    var startRow=TEAM_FIRST_ROW+existing;
    var n=players.length, total=existing+n;
    var iStat=colIdx(cols,"STATUS");

    sh.insertRowsAfter(startRow-1, n);

    // Values + formatting for the new rows (matches buildTeamSheet)
    var values=[], bgs=[], has=[], fws=[];
    players.forEach(function(p,i){
      var bg=(existing+i)%2===0 ? "#ffffff" : "#f5f5f5";
      var v=[],b=[],h=[],w=[];
      for(var c=0;c<totalCols;c++){ v.push(""); b.push(bg); h.push("center"); w.push("normal"); }
      v[0]=p.surname; v[1]=p.firstName; v[2]=p.number;
      h[0]="left"; h[1]="left";
      if(iStat>=0) games.forEach(function(g,gi){ w[TEAM_ROSTER_COLS+gi*GAME_COLS+iStat]="bold"; });
      values.push(v); bgs.push(b); has.push(h); fws.push(w);
    });
    var rng=sh.getRange(startRow,1,n,totalCols);
    rng.clearContent().clearNote().setBorder(false,false,false,false,false,false);
    rng.setValues(values).setBackgrounds(bgs).setHorizontalAlignments(has).setFontWeights(fws)
       .setFontFamily("Open Sans").setFontSize(11).setFontColor("#1a1a1a").setFontStyle("normal");
    players.forEach(function(p,i){
      if(p.dob) sh.getRange(startRow+i,1).setNote("DOB:"+p.dob);
      sh.setRowHeight(startRow+i,22);
    });
    SpreadsheetApp.flush();

    // STATUS formulas for the new rows only; existing rows are untouched
    applyStatusFormulas(sh,players,games,cols,division,cfg.startDate,getDivisionTiers(division),
      TEAM_ROSTER_COLS,GAME_COLS,startRow,n,!!cfg.qldNorms,cfg.womensDiv||null);

    // Redraw borders and colour rules over the whole, larger roster
    sh.getRange(TEAM_FIRST_ROW,1,total,totalCols).setBorder(false,false,false,false,false,false);
    applyTeamBorders(sh,games,cols,TEAM_ROSTER_COLS,GAME_COLS,total,totalCols);
    refreshTeamFormatting(sh,team,cfg);
    SpreadsheetApp.flush();

    team.players=(team.players||[]).concat(players);
    writeConfig(ss,cfg);

    return { added:n, team:team.name, players:total, max:max, url:ss.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

// ── addLadder ─────────────────────────────────────────────────────────────────
function addLadderToSheet(data) {
  var ss=openTracker(data.sheetUrl);
  if(ss.getSheetByName(LADDER_SHEET)) throw new Error("This tracker already has a Ladder.");
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    cfg.finalsTeams=Math.max(0,Math.min(Number(data.finalsTeams)||0,(cfg.teams||[]).length));
    cfg.ladderSystem=getLadderSystem({division:cfg.division, ladderSystem:data.ladderSystem, qldNorms:cfg.qldNorms});
    cfg.spreadsheetId=ss.getId();
    try{ cfg.webAppUrl=ScriptApp.getService().getUrl()||""; }catch(e){ cfg.webAppUrl=""; }
    writeConfig(ss,cfg);

    var ladderSheet=ss.insertSheet(LADDER_SHEET);
    var resultsSheet=ss.insertSheet(RESULTS_SHEET);
    buildResultsSheet(resultsSheet,cfg);
    SpreadsheetApp.flush();

    // Rebuild the Instructions tab so it includes the ladder section
    var instr=null;
    ss.getSheets().forEach(function(sh){ if(sh.getName().indexOf("📋 Instructions")===0) instr=sh; });
    if(instr){
      instr.getRange(1,1,instr.getMaxRows(),instr.getMaxColumns()).breakApart();
      buildInstructionsSheet(instr,cfg.division,cfg.tournamentName,cfg.ladderSystem,!!cfg.qldNorms,cfg.womensDiv||null);
      var pos=instr.getIndex();
      ss.setActiveSheet(ladderSheet);  ss.moveActiveSheet(pos+1);
      ss.setActiveSheet(resultsSheet); ss.moveActiveSheet(pos+2);
    }
    protectTrackerTabs(ss);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  var triggerOk=true;
  try{ ensureLadderTrigger(ss); }
  catch(e){ triggerOk=false; Logger.log("Ladder trigger not installed: "+e.message); }
  updateLadder(ss);
  return { url:ss.getUrl(), autoUpdate:triggerOk, ladderSystem:cfg.ladderSystem };
}

// ── enableAutoUpdate ──────────────────────────────────────────────────────────
// Switch the ladder's auto-update back on (e.g. for a sheet created before the
// trigger permission was granted) and recalculate straight away.
function enableAutoUpdate(data) {
  var ss=openTracker(data.sheetUrl);
  if(!ss.getSheetByName(LADDER_SHEET)) throw new Error("This tracker has no Ladder yet. Add one first.");
  ensureLadderTrigger(ss);
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try { updateLadder(ss, true); } finally { lock.releaseLock(); }
  return { autoUpdate:true };
}

// ── setFinalsTeams ────────────────────────────────────────────────────────────
// Change how many teams advance to finals, then redraw the Ladder (highlighting
// and the finals seeding list).
function setFinalsTeams(data) {
  var ss=openTracker(data.sheetUrl);
  if(!ss.getSheetByName(LADDER_SHEET)) throw new Error("This tracker has no Ladder yet. Add one first.");
  var n=Number(data.finalsTeams);
  if(!(n>=0)||Math.floor(n)!==n) throw new Error("Teams advancing to finals must be a whole number (0 or more).");
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    var teams=(cfg.teams||[]).length;
    if(n>teams) throw new Error("This tracker only has "+teams+" teams.");
    cfg.finalsTeams=n;
    writeConfig(ss,cfg);
    updateLadder(ss);
  } finally {
    lock.releaseLock();
  }
  return { finalsTeams:n };
}

// ── setPlayerDob ──────────────────────────────────────────────────────────────
// A player's age is fixed into their STATUS formulas when they are added, so a
// date of birth added later must rebuild that player's formulas. Other players
// and any pitching data already entered are not changed.
function setPlayerDob(data) {
  var ss=openTracker(data.sheetUrl);
  var dob=String(data.dob||"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dob)||isNaN(new Date(dob+"T00:00:00").getTime()))
    throw new Error("Enter a valid date of birth.");
  if(new Date(dob+"T00:00:00")>new Date()) throw new Error("Date of birth cannot be in the future.");
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    var team=findTeam(cfg, data.teamName);
    if(!team) throw new Error('Team "'+data.teamName+'" is not in this tracker.');
    var sh=ss.getSheetByName(team.name);
    if(!sh) throw new Error('The "'+team.name+'" tab is missing. If it was renamed, change the name back and try again.');

    var row=Number(data.row), n=countRosterRows(sh);
    if(!(row>=TEAM_FIRST_ROW&&row<TEAM_FIRST_ROW+n)) throw new Error("That player is no longer on the "+team.name+" tab. Reload the tracker and try again.");
    // Make sure the row still holds the player the form showed (rows can move if edited by hand)
    var v=sh.getRange(row,1,1,2).getDisplayValues()[0];
    if(String(v[0]).trim()!==String(data.surname||"").trim()||String(v[1]).trim()!==String(data.firstName||"").trim())
      throw new Error("The "+team.name+" tab has changed since it was loaded. Reload the tracker and try again.");

    var division=cfg.division;
    var cols=getGameColumns(division);
    var games=buildGameList(team.days||[]);
    var womensDiv=cfg.womensDiv||null;
    var age=getPlayerAge(dob,cfg.startDate,division);

    sh.getRange(row,1).setNote("DOB:"+dob);
    applyStatusFormulas(sh,[{dob:dob}],games,cols,division,cfg.startDate,getDivisionTiers(division),
      TEAM_ROSTER_COLS,cols.length,row,1,!!cfg.qldNorms,womensDiv);
    refreshTeamFormatting(sh,team,cfg);
    SpreadsheetApp.flush();

    var i=row-TEAM_FIRST_ROW;
    if(team.players&&team.players[i]) { team.players[i].dob=dob; writeConfig(ss,cfg); }
    return { team:team.name, player:(v[1]+" "+v[0]).trim(), dob:dob, age:age,
             ageSystem: isLittleLeagueDivision(division) ? "league age" : "age" };
  } finally {
    lock.releaseLock();
  }
}

// ── setLadderSystem ───────────────────────────────────────────────────────────
// Change the ladder rules of a tracker that already has a Ladder. The Results
// tab is rebuilt for the new rules (headings, help text, checks) and every
// result already entered is put back unchanged.
function setLadderSystemOnSheet(data) {
  var ss=openTracker(data.sheetUrl);
  if(!ss.getSheetByName(LADDER_SHEET)) throw new Error("This tracker has no Ladder yet. Add one first.");
  var system=String(data.ladderSystem||"");
  if(!LADDER_SYSTEMS[system]) throw new Error("Choose the ladder rules to use.");
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    var rs=ss.getSheetByName(RESULTS_SHEET);
    var rows=[];
    if(rs){
      var last=rs.getLastRow();
      if(last>=RESULTS_FIRST_ROW){
        var header=rs.getRange(3,1,1,RESULTS_COLS).getValues()[0];
        var legacy=String(header[7]).trim()==="Check";
        rows=rs.getRange(RESULTS_FIRST_ROW,1,last-RESULTS_FIRST_ROW+1,RESULTS_COLS).getValues().map(function(r){
          // Day, Home, Runs, Away, Runs, Home Inn, Away Inn, No Result
          return [r[1],r[2],r[3],r[4],r[5],r[6], legacy ? r[6] : r[7], !legacy&&r[8]===true];
        });
        while(rows.length&&rows[rows.length-1].slice(0,7).every(function(v){ return String(v).trim()===""; })&&!rows[rows.length-1][7]) rows.pop();
      }
    } else {
      rs=ss.insertSheet(RESULTS_SHEET);
    }

    cfg.ladderSystem=system;
    writeConfig(ss,cfg);
    buildResultsSheet(rs,cfg,rows.length);
    if(rows.length){
      rs.getRange(RESULTS_FIRST_ROW,2,rows.length,6).setValues(rows.map(function(r){ return r.slice(0,5).concat([r[5]]); }));
      rs.getRange(RESULTS_FIRST_ROW,8,rows.length,1).setValues(rows.map(function(r){ return [r[6]]; }));
      rs.getRange(RESULTS_FIRST_ROW,9,rows.length,1).setValues(rows.map(function(r){ return [r[7]]; }));
    }

    var instr=null;
    ss.getSheets().forEach(function(sh){ if(sh.getName().indexOf("📋 Instructions")===0) instr=sh; });
    if(instr){
      instr.getRange(1,1,instr.getMaxRows(),instr.getMaxColumns()).breakApart();
      buildInstructionsSheet(instr,cfg.division,cfg.tournamentName,system,!!cfg.qldNorms,cfg.womensDiv||null);
    }
    protectTrackerTabs(ss);
    SpreadsheetApp.flush();
    updateLadder(ss);
  } finally {
    lock.releaseLock();
  }
  return { ladderSystem:system, results:rows.length };
}

// ── applyDefaultAges (rebuild) ────────────────────────────────────────────────
// Rebuilds every player's STATUS formulas and the team tabs' colour rules with
// the current rules (default age for players with no DOB, pitcher/catcher
// rule, labels). Pitching data and any "✅ Verified" override are kept.
function applyDefaultAges(data) {
  var ss=openTracker(data.sheetUrl);
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  var updated=0, teamsDone=[];
  try {
    var cfg=readConfig(ss);
    var division=cfg.division, womensDiv=cfg.womensDiv||null;
    var cols=getGameColumns(division);
    (cfg.teams||[]).forEach(function(team){
      var sh=ss.getSheetByName(team.name);
      if(!sh) return;
      var games=buildGameList(team.days||[]);
      var roster=readRoster(sh);
      if(!roster.length) return;
      // Keep any "✅ Verified" a scorer typed over a STATUS formula
      var iStat=colIdx(cols,"STATUS"), keep=[];
      if(iStat>=0){
        var w=TEAM_ROSTER_COLS+games.length*cols.length;
        var rng=sh.getRange(TEAM_FIRST_ROW,1,roster.length,w);
        var f=rng.getFormulas(), v=rng.getValues();
        games.forEach(function(g,gi){
          var c=TEAM_ROSTER_COLS+gi*cols.length+iStat;
          for(var r=0;r<roster.length;r++){
            if(!f[r][c]&&String(v[r][c]).trim()!=="") keep.push([TEAM_FIRST_ROW+r,c+1,v[r][c]]);
          }
        });
      }
      applyStatusFormulas(sh,roster.map(function(p){ return {dob:p.dob}; }),games,cols,division,cfg.startDate,
        getDivisionTiers(division),TEAM_ROSTER_COLS,cols.length,TEAM_FIRST_ROW,roster.length,!!cfg.qldNorms,womensDiv);
      keep.forEach(function(k){ sh.getRange(k[0],k[1]).setValue(k[2]); });
      // STATUS labels such as "⛔ Rest, DH/PH/PR only" need the wider column
      if(iStat>=0) games.forEach(function(g,gi){
        sh.setColumnWidth(TEAM_ROSTER_COLS+gi*cols.length+iStat+1,cols[iStat].width);
      });
      refreshTeamFormatting(sh,team,cfg);
      var n=roster.filter(function(p){ return !p.dob&&(p.surname||p.firstName); }).length;
      updated+=roster.length;
      teamsDone.push(team.name+" ("+roster.length+" players, "+n+" with no DOB)");
    });
    protectTrackerTabs(ss);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return { updated:updated, teams:teamsDone, defaultAge:getDefaultAge(cfg.division, cfg.womensDiv||null) };
}

// ── renameTeam ────────────────────────────────────────────────────────────────
// The stored setup, the Results rows and the Ladder all match teams by name, so
// a team is renamed everywhere at once. A tab already renamed by hand (the old
// name's tab is gone and a tab with the new name exists) is picked up as is.
function renameTeam(data) {
  var ss=openTracker(data.sheetUrl);
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return renameTeamInSpreadsheet(ss, data.oldName, data.newName);
  } finally {
    lock.releaseLock();
  }
}

// Problem with a new team name, or "" if it can be used
function teamNameProblem(cfg, oldName, newName) {
  if(!newName) return "Enter the new team name.";
  if(newName.length>90) return "Team names can be at most 90 characters.";
  if(/[\[\]*?:\/\\]/.test(newName)) return "Team names can't contain [ ] * ? : / or \\.";
  var lower=newName.toLowerCase();
  var clash=(cfg.teams||[]).some(function(t){ return t.name!==oldName&&String(t.name).toLowerCase()===lower; });
  if(clash) return 'Another team is already called "'+newName+'".';
  var reserved=[CONFIG_SHEET,RESULTS_SHEET,LADDER_SHEET].some(function(n){ return n.toLowerCase()===lower; })||
    lower.indexOf("📋 instructions")===0;
  if(reserved) return '"'+newName+'" is used by the tracker itself. Choose another name.';
  return "";
}

// Results rows with oldName in Home (col 3) or Away (col 5): [[row, col], ...]
function resultCellsForTeam(values, oldName) {
  var cells=[];
  values.forEach(function(r,i){
    if(String(r[2]).trim()===oldName) cells.push([RESULTS_FIRST_ROW+i,3]);
    if(String(r[4]).trim()===oldName) cells.push([RESULTS_FIRST_ROW+i,5]);
  });
  return cells;
}

function renameTeamInSpreadsheet(ss, oldName, newName) {
  oldName=String(oldName||"").trim();
  newName=String(newName||"").trim().replace(/\s+/g," ");
  var cfg=readConfig(ss);
  var team=findTeam(cfg, oldName);
  if(!team) throw new Error('There is no team called "'+oldName+'" in this tracker.');
  if(newName===oldName) throw new Error("The new name is the same as the current one.");
  var problem=teamNameProblem(cfg, oldName, newName);
  if(problem) throw new Error(problem);

  var oldTab=ss.getSheetByName(oldName), newTab=ss.getSheetByName(newName);
  var otherTeamTab=newTab&&newTab!==oldTab&&(cfg.teams||[]).some(function(t){ return t.name===newName; });
  if(otherTeamTab) throw new Error('Another team is already called "'+newName+'".');
  if(oldTab&&newTab&&newTab!==oldTab)
    throw new Error('There is already a tab called "'+newName+'". Rename or delete that tab first.');
  if(!oldTab&&!newTab)
    throw new Error('The "'+oldName+'" tab is missing. Rename the tab back to "'+oldName+'", or to "'+newName+'", and try again.');
  if(oldTab) oldTab.setName(newName);

  team.name=newName;
  writeConfig(ss,cfg);

  // Results: dropdowns first (a value outside the list is rejected), then the rows
  var results=ss.getSheetByName(RESULTS_SHEET), renamed=0;
  if(results){
    var last=results.getLastRow();
    var rows=Math.max(0,last-RESULTS_FIRST_ROW+1);
    var validRows=Math.max(rows,results.getMaxRows()-RESULTS_FIRST_ROW+1);
    if(validRows>0){
      var teamRule=SpreadsheetApp.newDataValidation()
        .requireValueInList(cfg.teams.map(function(t){ return t.name; }),true)
        .setAllowInvalid(false).setHelpText("Pick a team from the list.").build();
      results.getRange(RESULTS_FIRST_ROW,3,validRows,1).setDataValidation(teamRule);
      results.getRange(RESULTS_FIRST_ROW,5,validRows,1).setDataValidation(teamRule);
    }
    if(rows>0){
      var vals=results.getRange(RESULTS_FIRST_ROW,1,rows,RESULTS_COLS).getValues();
      resultCellsForTeam(vals, oldName).forEach(function(rc){
        results.getRange(rc[0],rc[1]).setValue(newName); renamed++;
      });
    }
  }
  if(ss.getSheetByName(LADDER_SHEET)) updateLadder(ss);
  SpreadsheetApp.flush();
  return { oldName:oldName, newName:newName, resultsRenamed:renamed, tabWasRenamed:!oldTab };
}

// ── setGamesPerDay ────────────────────────────────────────────────────────────
// Where each existing game goes when a team's games per day change.
// oldDays/newDays: [{label, games}] (same days, same order).
// Returns { moves:[{from, to}] (game indexes), dropped:[old game indexes] }.
function planGameChange(oldDays, newDays) {
  if(oldDays.length!==newDays.length) throw new Error("The number of days can't be changed here.");
  var oldGames=buildGameList(oldDays), newGames=buildGameList(newDays);
  var moves=[], dropped=[];
  oldGames.forEach(function(g,from){
    var to=-1;
    newGames.forEach(function(n,ni){ if(n.dayIdx===g.dayIdx&&n.gameNum===g.gameNum) to=ni; });
    if(to<0) dropped.push(from); else moves.push({from:from,to:to});
  });
  return { moves:moves, dropped:dropped };
}

// data: {sheetUrl, teamName ("" = every team), days:[games per day]}
function setGamesPerDay(data) {
  var ss=openTracker(data.sheetUrl);
  var lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cfg=readConfig(ss);
    var counts=(data.days||[]).map(Number);
    counts.forEach(function(n){
      if(!(n===1||n===2)) throw new Error("Each day must have 1 or 2 games.");
    });
    var teams=data.teamName ? [findTeam(cfg, data.teamName)] : (cfg.teams||[]);
    if(!teams[0]) throw new Error('There is no team called "'+data.teamName+'" in this tracker.');
    var changed=[];
    teams.forEach(function(team){
      var oldDays=team.days||[];
      if(counts.length!==oldDays.length)
        throw new Error("This tracker has "+oldDays.length+" days; send games for every day.");
      var newDays=oldDays.map(function(d,i){ return { label:d.label, games:counts[i] }; });
      if(newDays.every(function(d,i){ return d.games===Number(oldDays[i].games); })) return;
      var sh=ss.getSheetByName(team.name);
      if(!sh) throw new Error('The "'+team.name+'" tab is missing. If it was renamed, use Rename Team first.');
      rebuildTeamGames(sh, team, oldDays, newDays, cfg);
      team.days=newDays;
      changed.push(team.name);
    });
    writeConfig(ss,cfg);
    var added=changed.length ? ensureResultRows(ss, expectedPoolGames(cfg.teams)+2) : 0;
    protectTrackerTabs(ss);
    if(ss.getSheetByName(LADDER_SHEET)) updateLadder(ss);
    SpreadsheetApp.flush();
    return { changed:changed, resultRowsAdded:added };
  } finally {
    lock.releaseLock();
  }
}

// Rebuild a team tab for new games per day, keeping roster, notes and entries
function rebuildTeamGames(sh, team, oldDays, newDays, cfg) {
  var division=cfg.division, cols=getGameColumns(division), G=cols.length;
  var iStat=colIdx(cols,"STATUS");
  var plan=planGameChange(oldDays, newDays);
  var n=countRosterRows(sh);
  var oldWidth=TEAM_ROSTER_COLS+buildGameList(oldDays).length*G;
  var roster=n ? sh.getRange(TEAM_FIRST_ROW,1,n,oldWidth) : null;
  var vals=roster ? roster.getValues() : [];
  var forms=roster ? roster.getFormulas() : [];
  var notes=n ? sh.getRange(TEAM_FIRST_ROW,1,n,1).getNotes() : [];

  // Entries in a game that would be removed: refuse, nothing is changed
  plan.dropped.forEach(function(gi){
    for(var r=0;r<n;r++) for(var c=0;c<G;c++){
      if(c===iStat&&forms[r][TEAM_ROSTER_COLS+gi*G+c]) continue;
      if(String(vals[r][TEAM_ROSTER_COLS+gi*G+c]).trim()!==""){
        var g=buildGameList(oldDays)[gi];
        throw new Error(team.name+": "+g.dayLabel+" game "+g.gameNum+" already has entries. Clear them first if that game is not being played.");
      }
    }
  });

  var players=vals.map(function(v,r){
    var m=String(notes[r][0]||"").match(/DOB:([\d-]+)/);
    return { surname:v[0], firstName:v[1], number:v[2], dob:m ? m[1] : "" };
  });
  var games=buildGameList(newDays);
  var maxCols=sh.getMaxColumns();
  sh.getRange(1,1,Math.max(sh.getMaxRows(),3),maxCols).breakApart();
  var need=TEAM_ROSTER_COLS+games.length*G;
  if(maxCols<need) sh.insertColumnsAfter(maxCols, need-maxCols);
  // Builds headers, borders, DOB notes, STATUS formulas and colour rules
  buildTeamSheet(sh,{players:players},games,cols,cfg.tournamentName,cfg.startDate,division,!!cfg.qldNorms,cfg.womensDiv||null);
  if(!n) return;
  sh.getRange(TEAM_FIRST_ROW,1,n,1).setNotes(notes);  // any other note text kept as it was

  // Entries back into their game's new columns. STATUS formulas were rebuilt;
  // a typed STATUS value ("✅ Verified") goes back over its formula.
  plan.moves.forEach(function(m){
    for(var c=0;c<G;c++){
      var src=TEAM_ROSTER_COLS+m.from*G+c, dst=TEAM_ROSTER_COLS+m.to*G+c+1;
      if(c===iStat){
        for(var r=0;r<n;r++){
          if(!forms[r][src]&&String(vals[r][src]).trim()!=="") sh.getRange(TEAM_FIRST_ROW+r,dst).setValue(vals[r][src]);
        }
        continue;
      }
      var out=[], any=false;
      for(var r2=0;r2<n;r2++){
        var v=forms[r2][src] ? forms[r2][src] : vals[r2][src];
        out.push([v]); if(String(v).trim()!=="") any=true;
      }
      if(any) sh.getRange(TEAM_FIRST_ROW,dst,n,1).setValues(out);
    }
  });
}

// Make sure the Results tab has at least `want` game rows. New rows copy the
// last row (format, dropdowns, checkbox, Check formula) and are numbered on.
function ensureResultRows(ss, want) {
  var rs=ss.getSheetByName(RESULTS_SHEET);
  if(!rs) return 0;
  var last=rs.getLastRow();
  if(last<RESULTS_FIRST_ROW) return 0;
  var nums=rs.getRange(RESULTS_FIRST_ROW,1,last-RESULTS_FIRST_ROW+1,1).getValues();
  var have=0;
  nums.forEach(function(v,i){ if(String(v[0]).trim()!=="") have=i+1; });
  if(!have||have>=want) return 0;
  var lastRow=RESULTS_FIRST_ROW+have-1, add=want-have;
  if(rs.getMaxRows()<lastRow+add) rs.insertRowsAfter(rs.getMaxRows(), lastRow+add-rs.getMaxRows());
  var src=rs.getRange(lastRow,1,1,RESULTS_COLS);
  for(var i=1;i<=add;i++){
    var dst=rs.getRange(lastRow+i,1,1,RESULTS_COLS);
    src.copyTo(dst);
    rs.getRange(lastRow+i,2,1,8).clearContent();
    rs.getRange(lastRow+i,9).setValue(false);
    rs.getRange(lastRow+i,1).setValue(have+i);
  }
  return add;
}
