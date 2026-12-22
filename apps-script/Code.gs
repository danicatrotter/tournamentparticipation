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
