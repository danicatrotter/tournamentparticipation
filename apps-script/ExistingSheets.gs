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
