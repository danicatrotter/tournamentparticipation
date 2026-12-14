import { useState } from "react";
import {
  uid, parseRosterPaste, LADDER_SYSTEMS, defaultLadderSystem, callApi,
  inp, sel, lbl, sub, card, sec, secT, divider, btn, okBox, errBox,
} from "./shared.js";

const blankPlayer = () => ({ id:uid(), surname:"", firstName:"", number:"", dob:"" });

// Work on a tracker that has already been created: add players, add a ladder
export default function ExistingTracker() {
  const [sheetUrl, setSheetUrl] = useState("");
  const [info,     setInfo]     = useState(null);   // result of listTeams
  const [busy,     setBusy]     = useState("");     // "load" | "players" | "ladder"
  const [loadErr,  setLoadErr]  = useState("");

  const [teamName, setTeamName] = useState("");
  const [players,  setPlayers]  = useState([blankPlayer()]);
  const [pasteOpen,setPasteOpen]= useState(false);
  const [pasteText,setPasteText]= useState("");
  const [playerMsg,setPlayerMsg]= useState(null);   // {ok, text}

  const [finalsTeams, setFinalsTeams] = useState(4);
  const [ladderSystem,setLadderSystem]= useState("LL");
  const [newRules,    setNewRules]    = useState("");
  const [ladderMsg,   setLadderMsg]   = useState(null);
  const [newFinals,   setNewFinals]   = useState(0);    // finals teams on a tracker that has a ladder

  const [dobTeam,   setDobTeam]   = useState("");
  const [dobRow,    setDobRow]    = useState("");      // team tab row of the chosen player
  const [dobValue,  setDobValue]  = useState("");
  const [dobMsg,    setDobMsg]    = useState(null);

  const [renTeam,   setRenTeam]   = useState("");
  const [renName,   setRenName]   = useState("");
  const [renMsg,    setRenMsg]    = useState(null);

  const [gpdTeam,   setGpdTeam]   = useState("");     // "" = every team
  const [gpdDays,   setGpdDays]   = useState([]);     // games per day
  const [gpdMsg,    setGpdMsg]    = useState(null);

  const load = async (keepMessages=false) => {
    setBusy("load"); setLoadErr("");
    if (!keepMessages) { setPlayerMsg(null); setLadderMsg(null); setDobMsg(null); setRenMsg(null); setGpdMsg(null); }
    try {
      const data = await callApi({ action:"listTeams", sheetUrl });
      setInfo(data);
      setTeamName(t => data.teams.some(x=>x.name===t) ? t : (data.teams[0]?.name || ""));
      setLadderSystem(data.ladderSystem || defaultLadderSystem(data.division, data.qldNorms));
      setFinalsTeams(f => Math.min(f, data.teams.length));
      setNewFinals(data.finalsTeams || 0);
      setNewRules(data.ladderSystem || "");
      setDobTeam(t => data.teams.some(x=>x.name===t) ? t : (data.teams[0]?.name || ""));
      setRenTeam(t => data.teams.some(x=>x.name===t) ? t : (data.teams[0]?.name || ""));
      setGpdTeam(t => (t && data.teams.some(x=>x.name===t)) ? t : "");
      setGpdDays([]);
    } catch(err) {
      setInfo(null); setLoadErr(err.message);
    } finally { setBusy(""); }
  };

  const team = info?.teams.find(t=>t.name===teamName);
  const room = info && team && team.players!==null ? info.maxPlayers - team.players : 0;
  const filled = players.filter(p=>p.surname.trim()||p.firstName.trim());

  const updatePlayer = (id,f,v) => setPlayers(p=>p.map(pl=>pl.id===id?{...pl,[f]:v}:pl));

  const applyPaste = () => {
    const rows = parseRosterPaste(pasteText);
    if (!rows.length) { setPlayerMsg({ok:false,text:"No valid rows. Copy data rows only - do not include the header row."}); return; }
    setPlayers(rows); setPasteOpen(false); setPasteText(""); setPlayerMsg(null);
  };

  const addPlayers = async () => {
    if (!filled.length) { setPlayerMsg({ok:false,text:"Enter at least one player's name."}); return; }
    if (filled.length > room) { setPlayerMsg({ok:false,text:`${teamName} only has room for ${room} more player(s).`}); return; }
    const missingDob = filled.filter(p=>!p.dob).length;
    if (missingDob && !confirm(`${missingDob} player(s) have no date of birth. Their pitching rules will use the division's default age${info&&info.division==="AWC" ? " (Women's: treated as over 18)" : ""}. Continue?`)) return;
    setBusy("players"); setPlayerMsg(null);
    try {
      const data = await callApi({ action:"addPlayers", sheetUrl, teamName, players:filled });
      setPlayerMsg({ok:true,text:`✅ Added ${data.added} player(s) to ${data.team} (${data.players}/${data.max}). STATUS formulas and colour rules are in place.`});
      setPlayers([blankPlayer()]);
      await load(true);
    } catch(err) {
      setPlayerMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const enableAutoUpdate = async () => {
    setBusy("auto"); setLadderMsg(null);
    try {
      await callApi({ action:"enableAutoUpdate", sheetUrl });
      setLadderMsg({ok:true,text:"✅ Auto-update is on and the ladder has been recalculated."});
      await load(true);
    } catch(err) {
      setLadderMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const dobRoster = info?.teams.find(t=>t.name===dobTeam)?.roster || [];
  const dobPlayer = dobRoster.find(p=>String(p.row)===String(dobRow));
  const pickDobPlayer = (row) => {
    setDobRow(row);
    setDobValue(dobRoster.find(p=>String(p.row)===String(row))?.dob || "");
    setDobMsg(null);
  };

  const saveDob = async () => {
    if (!dobPlayer) { setDobMsg({ok:false,text:"Choose a player."}); return; }
    if (!dobValue)  { setDobMsg({ok:false,text:"Choose a date of birth."}); return; }
    setBusy("dob"); setDobMsg(null);
    try {
      const data = await callApi({ action:"setPlayerDob", sheetUrl, teamName:dobTeam, row:dobPlayer.row,
        surname:dobPlayer.surname, firstName:dobPlayer.firstName, dob:dobValue });
      setDobMsg({ok:true,text:`✅ ${data.player} (${data.team}) saved with date of birth ${data.dob} - ${data.ageSystem} ${data.age}. Their STATUS formulas now use this age.`});
      await load(true);
    } catch(err) {
      setDobMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const renameTeam = async () => {
    const newName = renName.trim().replace(/\s+/g," ");
    if (!newName) { setRenMsg({ok:false,text:"Enter the new team name."}); return; }
    setBusy("rename"); setRenMsg(null);
    try {
      const data = await callApi({ action:"renameTeam", sheetUrl, oldName:renTeam, newName });
      setRenMsg({ok:true,text:`✅ ${data.oldName} is now ${data.newName}. The team tab, ${data.resultsRenamed} Results entr${data.resultsRenamed===1?"y":"ies"}, the Results dropdowns and the Ladder were updated.`});
      setRenTeam(data.newName); setRenName("");
      setTeamName(t => t===data.oldName ? data.newName : t);
      setDobTeam(t => t===data.oldName ? data.newName : t);
      await load(true);
    } catch(err) {
      setRenMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  // Games per day: the chosen team's current schedule (first team's for "every team")
  const gpdSource = info ? (info.teams.find(t=>t.name===gpdTeam) || info.teams[0]) : null;
  const gpdCurrent = (gpdSource?.days || []).map(d=>d.games);
  const gpdShown = gpdDays.length===gpdCurrent.length ? gpdDays : gpdCurrent;
  const gpdDiffers = (info?.teams||[]).filter(t=>!gpdTeam||t.name===gpdTeam)
    .some(t=>(t.days||[]).some((d,i)=>d.games!==gpdShown[i]));

  const saveGamesPerDay = async () => {
    const who = gpdTeam || "every team";
    if (!confirm(`Rebuild ${who}'s tab${gpdTeam?"":"s"} with these games per day? Pitch counts, catching and DO entries are kept and moved to the right game.`)) return;
    setBusy("gpd"); setGpdMsg(null);
    try {
      const data = await callApi({ action:"setGamesPerDay", sheetUrl, teamName:gpdTeam, days:gpdShown });
      setGpdMsg({ok:true,text: data.changed.length
        ? `✅ Updated ${data.changed.join(", ")}. Entries were moved to their game and every STATUS formula was rebuilt.`
        : "No changes - those teams already had these games per day."});
      setGpdDays([]);
      await load(true);
    } catch(err) {
      setGpdMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const saveFinals = async () => {
    setBusy("finals"); setLadderMsg(null);
    try {
      const data = await callApi({ action:"setFinalsTeams", sheetUrl, finalsTeams:newFinals });
      setLadderMsg({ok:true,text: data.finalsTeams
        ? `✅ Top ${data.finalsTeams} now advance to finals. The Ladder's highlighting and seeding list have been updated.`
        : "✅ Finals teams cleared. The Ladder no longer highlights or seeds any teams."});
      await load(true);
    } catch(err) {
      setLadderMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const saveRules = async () => {
    setBusy("rules"); setLadderMsg(null);
    try {
      const data = await callApi({ action:"setLadderSystem", sheetUrl, ladderSystem:newRules });
      setLadderMsg({ok:true,text:`✅ Ladder rules changed to ${LADDER_SYSTEMS[data.ladderSystem]}. The Results tab, Instructions and Ladder were updated; ${data.results} result row(s) kept.`});
      await load(true);
    } catch(err) {
      setLadderMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  const addLadder = async () => {
    setBusy("ladder"); setLadderMsg(null);
    try {
      const data = await callApi({ action:"addLadder", sheetUrl, finalsTeams, ladderSystem });
      setLadderMsg({ok:true,text: data.autoUpdate
        ? "✅ Ladder and Results tabs added. The ladder updates automatically as results are entered."
        : "✅ Ladder and Results tabs added. Auto-update could not be switched on, so use the 🔄 Recalculate link on the Ladder tab after entering results."});
      await load(true);
    } catch(err) {
      setLadderMsg({ok:false,text:err.message});
    } finally { setBusy(""); }
  };

  return (
    <>
      {/* ── Find the tracker ─────────────────────────────────────────── */}
      <div style={sec}>
        <div style={secT}>🔗 Open an Existing Tracker</div>
        <label style={lbl}>Spreadsheet Link</label>
        <div style={{display:"flex",gap:8}}>
          <input style={inp} value={sheetUrl} onChange={e=>setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."/>
          <button style={{...btn(),whiteSpace:"nowrap"}} disabled={!sheetUrl.trim()||busy==="load"} onClick={()=>load()}>
            {busy==="load" ? "Loading…" : "Load"}
          </button>
        </div>
        <div style={sub}>Use the link of the sheet you enter results in. A copy you made works too once it is shared with the tracker's Google account as Editor - Load tells you which account.</div>
        {loadErr && <div style={errBox}>{loadErr}</div>}

        {info && (
          <div style={{marginTop:14,fontSize:"0.84rem",color:"#c8d8e8",lineHeight:1.8}}>
            <strong style={{color:"#c8a84b"}}>{info.tournamentName}</strong> · {info.divisionLabel || info.division}{info.qldNorms ? " · QLD State Titles (BQ norms)" : ""} · max {info.maxPlayers} players per team
            <div style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:6}}>
              {info.teams.map(t=>(
                <span key={t.name} style={{background:"rgba(200,168,75,0.08)",border:"1px solid rgba(200,168,75,0.2)",borderRadius:6,padding:"2px 10px",fontSize:"0.76rem"}}>
                  {t.name}: {t.players===null ? "tab missing" : `${t.players}/${info.maxPlayers}`}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {info && (
        <>
          {/* ── Add players ────────────────────────────────────────────── */}
          <div style={sec}>
            <div style={secT}>➕ Add Players</div>
            <div style={card}>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:14}}>
                <div>
                  <label style={lbl}>Team</label>
                  <select style={sel} value={teamName} onChange={e=>setTeamName(e.target.value)}>
                    {info.teams.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}
                  </select>
                </div>
                <div style={{alignSelf:"end",fontSize:"0.78rem",color:room>0?"#8fa8c8":"#f08080",paddingBottom:8}}>
                  {team?.players===null ? "This team's tab is missing or was renamed." :
                    room>0 ? `Room for ${room} more player(s).` : "This team is at the roster maximum."}
                </div>
              </div>

              <button style={{...btn("ghost"),fontSize:"0.76rem",padding:"5px 12px",marginBottom:10}}
                onClick={()=>setPasteOpen(o=>!o)}>
                {pasteOpen ? "▲ Hide Paste" : "📋 Paste Players from Spreadsheet"}
              </button>
              {pasteOpen && (
                <div style={{background:"rgba(200,168,75,0.06)",border:"1px solid rgba(200,168,75,0.2)",borderRadius:8,padding:12,marginBottom:12}}>
                  <div style={{fontSize:"0.76rem",color:"#8fa8c8",marginBottom:8}}>
                    Columns: <strong style={{color:"#c8a84b"}}>Surname · First Name · # · Date of Birth</strong>. Data rows only.
                  </div>
                  <textarea style={{...inp,fontFamily:"monospace",fontSize:"0.78rem",minHeight:70,resize:"vertical",marginBottom:8}}
                    value={pasteText} onChange={e=>setPasteText(e.target.value)}
                    placeholder={"Smith\tJohn\t7\t15/04/2013"}/>
                  <button style={btn()} onClick={applyPaste}>✓ Use These Rows</button>
                </div>
              )}

              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 55px 130px 28px",gap:6,marginBottom:4,paddingBottom:4,borderBottom:"1px solid rgba(200,168,75,0.15)"}}>
                {["Surname","First Name","#","Date of Birth",""].map((h,i)=>(
                  <span key={i} style={{fontSize:"0.7rem",color:"#5a7a9a"}}>{h}</span>
                ))}
              </div>
              {players.map(pl=>(
                <div key={pl.id} style={{display:"grid",gridTemplateColumns:"1fr 1fr 55px 130px 28px",gap:6,marginBottom:5}}>
                  <input style={inp} placeholder="Surname" value={pl.surname} onChange={e=>updatePlayer(pl.id,"surname",e.target.value)}/>
                  <input style={inp} placeholder="First name" value={pl.firstName} onChange={e=>updatePlayer(pl.id,"firstName",e.target.value)}/>
                  <input style={inp} placeholder="#" value={pl.number} onChange={e=>updatePlayer(pl.id,"number",e.target.value)}/>
                  <input style={{...inp,fontSize:"0.78rem"}} type="date" value={pl.dob} onChange={e=>updatePlayer(pl.id,"dob",e.target.value)}/>
                  <button style={{...btn("danger"),padding:"6px 8px",fontSize:"0.78rem"}}
                    onClick={()=>setPlayers(p=>p.length>1?p.filter(x=>x.id!==pl.id):[blankPlayer()])}>✕</button>
                </div>
              ))}
              {players.length<room && (
                <button style={{...btn("ghost"),marginTop:8,fontSize:"0.76rem"}} onClick={()=>setPlayers(p=>[...p,blankPlayer()])}>+ Another Player</button>
              )}
              <div style={sub}>The date of birth sets each player's age-based pitching rules (league age for LL divisions, actual age for others).</div>

              <div style={divider}/>
              <button style={btn()} disabled={busy==="players"||room<=0} onClick={addPlayers}>
                {busy==="players" ? "Adding…" : `➕ Add ${filled.length||""} Player${filled.length===1?"":"s"} to ${teamName}`}
              </button>
              {playerMsg && <div style={playerMsg.ok?okBox:errBox}>{playerMsg.text}</div>}
            </div>
          </div>

          {/* ── Fix date of birth ──────────────────────────────────────── */}
          <div style={sec}>
            <div style={secT}>🎂 Fix Date of Birth</div>
            <div style={{fontSize:"0.82rem",color:"#8fa8c8",marginBottom:14}}>
              For a player added without a date of birth, or with the wrong one. Their pitching rules are rebuilt for the correct age. Pitch counts already entered are kept.
            </div>
            <div style={card}>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1.4fr 1fr",gap:12}}>
                <div>
                  <label style={lbl}>Team</label>
                  <select style={sel} value={dobTeam} onChange={e=>{setDobTeam(e.target.value); setDobRow(""); setDobValue(""); setDobMsg(null);}}>
                    {info.teams.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Player</label>
                  <select style={sel} value={dobRow} onChange={e=>pickDobPlayer(e.target.value)}>
                    <option value="">Choose a player…</option>
                    {dobRoster.map(p=>(
                      <option key={p.row} value={p.row}>
                        {p.number ? `#${p.number} ` : ""}{p.firstName} {p.surname}{p.dob ? "" : "  (no DOB)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Date of Birth</label>
                  <input style={inp} type="date" value={dobValue} disabled={!dobPlayer} onChange={e=>setDobValue(e.target.value)}/>
                </div>
              </div>
              {dobPlayer && (
                <div style={sub}>Currently: {dobPlayer.dob || (info.division==="AWC" ? "no date of birth (treated as over 18)" : "no date of birth (the division's default age is used)")}</div>
              )}
              <button style={{...btn(),marginTop:14}}
                disabled={busy==="dob"||!dobPlayer||!dobValue||dobValue===dobPlayer?.dob} onClick={saveDob}>
                {busy==="dob" ? "Saving…" : "🎂 Save Date of Birth"}
              </button>
              <div style={sub}>If you typed ✅ Verified over a STATUS cell for this player, saving puts the formula back - re-check that game afterwards.</div>
              {dobMsg && <div style={dobMsg.ok?okBox:errBox}>{dobMsg.text}</div>}
            </div>
          </div>

          {/* ── Rename team ────────────────────────────────────────────── */}
          <div style={sec}>
            <div style={secT}>✏️ Rename Team</div>
            <div style={{fontSize:"0.82rem",color:"#8fa8c8",marginBottom:14}}>
              Renames the team everywhere at once: its tab, the Results entries and dropdowns, and the Ladder. Renaming the tab by hand disconnects it from the Results and Ladder - if you already did, pick the old name here and enter the new tab name.
            </div>
            <div style={card}>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                <div>
                  <label style={lbl}>Team</label>
                  <select style={sel} value={renTeam} onChange={e=>{setRenTeam(e.target.value); setRenMsg(null);}}>
                    {info.teams.map(t=><option key={t.name} value={t.name}>{t.name}{t.players===null ? "  (tab missing)" : ""}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>New Name</label>
                  <input style={inp} value={renName} maxLength={90} placeholder="New team name"
                    onChange={e=>{setRenName(e.target.value); setRenMsg(null);}}/>
                </div>
              </div>
              <button style={{...btn(),marginTop:14}}
                disabled={busy==="rename"||!renTeam||!renName.trim()||renName.trim()===renTeam} onClick={renameTeam}>
                {busy==="rename" ? "Renaming…" : "✏️ Rename Team"}
              </button>
              {renMsg && <div style={renMsg.ok?okBox:errBox}>{renMsg.text}</div>}
            </div>
          </div>

          {/* ── Games per day ──────────────────────────────────────────── */}
          <div style={sec}>
            <div style={secT}>📅 Games per Day</div>
            <div style={{fontSize:"0.82rem",color:"#8fa8c8",marginBottom:14}}>
              If a team's schedule was set up with the wrong number of games, fix it here. The team's tab is rebuilt with the right game columns; pitch counts, catching and DO entries already entered stay with their day and game, and every STATUS formula is rebuilt. A game can only be removed if nothing has been entered in it.
            </div>
            <div style={card}>
              <label style={lbl}>Team</label>
              <select style={sel} value={gpdTeam} onChange={e=>{setGpdTeam(e.target.value); setGpdDays([]); setGpdMsg(null);}}>
                <option value="">Every team</option>
                {info.teams.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
              <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
                {(gpdSource?.days||[]).map((d,i)=>(
                  <div key={i} style={{background:"rgba(200,168,75,0.05)",border:"1px solid rgba(200,168,75,0.14)",
                    borderRadius:6,padding:"5px 10px",display:"flex",alignItems:"center",gap:7}}>
                    <span style={{color:"#8fa8c8",fontSize:"0.76rem"}}>{d.label}</span>
                    <select style={{...sel,width:88,padding:"3px 6px",fontSize:"0.76rem"}} value={gpdShown[i]}
                      onChange={e=>{const v=[...gpdShown]; v[i]=Number(e.target.value); setGpdDays(v); setGpdMsg(null);}}>
                      <option value={1}>1 Game</option>
                      <option value={2}>2 Games</option>
                    </select>
                  </div>
                ))}
              </div>
              {!gpdTeam && <div style={sub}>Every team gets this schedule. Starting point shown: {info.teams[0]?.name}'s current schedule.</div>}
              <button style={{...btn(),marginTop:14}} disabled={busy==="gpd"||!gpdDiffers} onClick={saveGamesPerDay}>
                {busy==="gpd" ? "Rebuilding…" : "📅 Save Games per Day"}
              </button>
              {gpdMsg && <div style={gpdMsg.ok?okBox:errBox}>{gpdMsg.text}</div>}
            </div>
          </div>

          {/* ── Add ladder ─────────────────────────────────────────────── */}
          <div style={sec}>
            <div style={secT}>🏆 Ladder</div>
            {info.hasLadder ? (
              <div style={{fontSize:"0.84rem",color:"#8fa8c8",lineHeight:1.7}}>
                This tracker already has a Ladder ({LADDER_SYSTEMS[info.ladderSystem]}). Enter results on its 📝 Results tab.
                <div style={{marginTop:8}}>
                  Auto-update (on by default - switched on when you click Load):{" "}
                  {info.autoUpdate===true  && <strong style={{color:"#a8e0b8"}}>On</strong>}
                  {info.autoUpdate===false && <strong style={{color:"#f08080"}}>Off - the ladder won't change when results are entered</strong>}
                  {info.autoUpdate===null  && <strong style={{color:"#c8a84b"}}>Unknown</strong>}
                </div>
                {info.autoUpdate!==true && info.autoUpdateError && (
                  <div style={errBox}>Auto-update could not be switched on automatically: {info.autoUpdateError}</div>
                )}
                {info.autoUpdate!==true && (
                  <button style={{...btn(),marginTop:12}} disabled={busy==="auto"} onClick={enableAutoUpdate}>
                    {busy==="auto" ? "Switching on…" : "🔄 Turn On Auto-Update & Recalculate"}
                  </button>
                )}
                <div style={{marginTop:16}}>
                  <label style={lbl}>Teams Advancing to Finals</label>
                  <div style={{display:"flex",gap:8,alignItems:"center"}}>
                    <input style={{...inp,width:90}} type="number" min={0} max={info.teams.length} value={newFinals}
                      onChange={e=>setNewFinals(Math.max(0,Math.min(info.teams.length,Number(e.target.value)||0)))}/>
                    <button style={{...btn(),whiteSpace:"nowrap"}}
                      disabled={busy==="finals"||newFinals===(info.finalsTeams||0)} onClick={saveFinals}>
                      {busy==="finals" ? "Saving…" : "💾 Save"}
                    </button>
                  </div>
                  <div style={sub}>
                    Currently {info.finalsTeams ? `top ${info.finalsTeams}` : "not set"}. Saving recalculates the Ladder: the top teams are highlighted and listed as finals seeds. 0 = no finals line.
                  </div>
                </div>
                <div style={{marginTop:16}}>
                  <label style={lbl}>Ladder Rules</label>
                  <div style={{display:"flex",gap:8,alignItems:"center"}}>
                    <select style={{...sel,flex:1}} value={newRules} onChange={e=>setNewRules(e.target.value)}>
                      {Object.entries(LADDER_SYSTEMS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                    </select>
                    <button style={{...btn(),whiteSpace:"nowrap"}}
                      disabled={busy==="rules"||!newRules||newRules===info.ladderSystem} onClick={saveRules}>
                      {busy==="rules" ? "Saving…" : "💾 Save"}
                    </button>
                  </div>
                  <div style={sub}>
                    For a tournament with its own ranking rules (e.g. a pilot). Results already entered are kept; the Results tab, Instructions and Ladder are updated to the new rules.
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div style={{fontSize:"0.82rem",color:"#8fa8c8",marginBottom:14}}>
                  This tracker was created before the ladder existed. Add the 📝 Results and 🏆 Ladder tabs to it. Team tabs and pitching data are not changed.
                </div>
                <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:12}}>
                  <div>
                    <label style={lbl}>Ladder Rules</label>
                    <select style={sel} value={ladderSystem} onChange={e=>setLadderSystem(e.target.value)}>
                      {Object.entries(LADDER_SYSTEMS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={lbl}>Teams Advancing to Finals</label>
                    <input style={inp} type="number" min={0} max={info.teams.length} value={finalsTeams}
                      onChange={e=>setFinalsTeams(Math.max(0,Math.min(info.teams.length,Number(e.target.value)||0)))}/>
                  </div>
                </div>
                <button style={{...btn(),marginTop:16}} disabled={busy==="ladder"} onClick={addLadder}>
                  {busy==="ladder" ? "Adding…" : "🏆 Add Ladder to This Tracker"}
                </button>
              </>
            )}
            {ladderMsg && <div style={ladderMsg.ok?okBox:errBox}>{ladderMsg.text}</div>}
          </div>
        </>
      )}
    </>
  );
}
