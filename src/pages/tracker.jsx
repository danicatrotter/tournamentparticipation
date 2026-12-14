import { useState, useCallback } from "react";
import ExistingTracker from "./existing.jsx";
import {
  uid, parseRosterPaste, LADDER_SYSTEMS, defaultLadderSystem, qldMaxPlayers, callApi,
  inp, sel, lbl, sub, card, sec, secT, divider, btn,
} from "./shared.js";
import { DAYS_OF_WEEK, getDayLabels, buildTeamsPayload, reviewWarnings } from "./review.mjs";
const DIVISIONS = ["LL","IL","JL","SL","AYC U16","AYC U18","AWC","AYWC"];
const DIVISION_NAMES = {
  "LL":     "Little League (LL)",
  "IL":     "Intermediate League (IL)",
  "JL":     "Junior League (JL)",
  "SL":     "Senior League (SL)",
  "AYC U16":"Australian Youth Championship U16 (AYC U16)",
  "AYC U18":"Australian Youth Championship U18 (AYC U18)",
  "AWC":    "Australian Women's Championship (AWC)",
  "AYWC":   "Australian Youth Women's Championship (AYWC)",
};
const DIVISION_MAX_PLAYERS = {
  "LL":14,"IL":14,"JL":14,"SL":16,
  "AYC U16":20,"AYC U18":20,"AWC":18,"AYWC":16,
};
const DIVISION_INFO = {
  "LL":     "Max 14 players · League age 9-12 · Cannot pitch in both games of a double-header",
  "IL":     "Max 14 players · League age 11-13 · Cannot pitch in both games of a double-header",
  "JL":     "Max 14 players · League age 12-14 · Can pitch in game 2 if ≤30 pitches in game 1 (League Age 12 exception applies)",
  "SL":     "Max 16 players · League age 13-16 · Can pitch in game 2 if ≤30 pitches in game 1",
  "AYC U16":"18-20 players · Actual age at tournament start · One outing per day only",
  "AYC U18":"18-20 players · Actual age at tournament start · One outing per day only",
  "AWC":    "Max 18 players · Players 18+ at tournament start have no pitch limits · Under 18 rules apply",
  "AYWC":   "Max 16 players · Actual age at tournament start · One outing per day only",
};

const emptyPlayer = () => ({ id:uid(), surname:"", firstName:"", number:"", dob:"" });
const emptyTeam   = (dayCount) => ({
  id:uid(), name:"",
  schedule: Array.from({length:dayCount},(_,i)=>({dayIdx:i,games:1})),
  players:[emptyPlayer()]
});
const emptyDay = (i) => ({ id:uid(), label:DAYS_OF_WEEK[i%7], games:1 });

export default function App() {
  const [step,        setStep]        = useState(1);
  const [tourneyName, setTourneyName] = useState("Tournament 2025");
  const [startDate,   setStartDate]   = useState("");
  const [email,       setEmail]       = useState("");
  const [division,    setDivision]    = useState("JL");
  const [numDays,     setNumDays]     = useState(3);
  const [finalsTeams, setFinalsTeams] = useState(4);
  const [ladderSystem,setLadderSystem]= useState(defaultLadderSystem("JL"));
  const [qldNorms,    setQldNorms]    = useState(false);
  const [womensDiv,   setWomensDiv]   = useState(1);   // QLD Women's State Titles: Division 1 or 2
  const showWomensDiv = qldNorms && division==="AWC";
  const [mode,        setMode]        = useState("new");  // "new" | "existing"
  const [sameSchedule,setSameSchedule]= useState(true);   // every team plays the games set on each day
  const [days,        setDays]        = useState([emptyDay(0),emptyDay(1),emptyDay(2)]);
  const [teams,       setTeams]       = useState(() => [emptyTeam(3), emptyTeam(3)]);
  const [sheetUrl,    setSheetUrl]    = useState("");
  const [errMsg,      setErrMsg]      = useState("");
  const [pasteOpen,   setPasteOpen]   = useState({});
  const [pasteText,   setPasteText]   = useState({});
  const [pasteErr,    setPasteErr]    = useState({});

  const maxPlayers = qldMaxPlayers(division, qldNorms) || DIVISION_MAX_PLAYERS[division] || 16;

  // When start date changes, auto-fill day labels
  const handleStartDate = (val) => {
    setStartDate(val);
    if (val) {
      const labels = getDayLabels(val, numDays);
      setDays(prev => prev.map((d,i) => ({...d, label: labels[i]||d.label})));
    }
  };

  const setDayCount = (n) => {
    n = Math.max(1, Math.min(10, Number(n)));
    setNumDays(n);
    const labels = getDayLabels(startDate, n);
    setDays(prev => {
      const next = [...prev];
      while (next.length < n) next.push({id:uid(), label: labels[next.length]||DAYS_OF_WEEK[next.length%7], games:1});
      return next.slice(0,n).map((d,i) => startDate ? {...d, label:labels[i]||d.label} : d);
    });
    setTeams(prev => prev.map(t => {
      const sched = [];
      for (let i=0; i<n; i++) {
        const ex = t.schedule && t.schedule.find(s=>s.dayIdx===i);
        sched.push({dayIdx:i, games: ex ? ex.games : 1});
      }
      return {...t, schedule:sched};
    }));
  };

  const updateDay = (i,f,v) => setDays(p => p.map((d,j) => j===i ? {...d,[f]:v} : d));

  // Turning "same schedule" off starts each team from the shared day settings
  const toggleSameSchedule = (on) => {
    if (!on) setTeams(p => p.map(t => ({...t, schedule: days.map((d,i)=>({dayIdx:i, games:Number(d.games)||1}))})));
    setSameSchedule(on);
  };

  const addTeam    = () => setTeams(p => p.length < 20 ? [...p, emptyTeam(numDays)] : p);
  const removeTeam = (id) => setTeams(p => p.filter(t=>t.id!==id));
  const updateTeam = (id,f,v) => setTeams(p => p.map(t=>t.id===id?{...t,[f]:v}:t));

  const updateSchedule = (tid,dayIdx,games) => {
    setTeams(p => p.map(t => {
      if(t.id!==tid) return t;
      const sched = t.schedule.map(s => s.dayIdx===dayIdx ? {...s,games} : s);
      return {...t,schedule:sched};
    }));
  };

  const addPlayer    = (tid) => setTeams(p => p.map(t =>
    t.id===tid && t.players.length < maxPlayers ? {...t,players:[...t.players,emptyPlayer()]} : t));
  const removePlayer = (tid,pid) => setTeams(p => p.map(t =>
    t.id===tid ? {...t,players:t.players.filter(pl=>pl.id!==pid)} : t));
  const updatePlayer = (tid,pid,f,v) => setTeams(p => p.map(t =>
    t.id===tid ? {...t,players:t.players.map(pl=>pl.id===pid?{...pl,[f]:v}:pl)} : t));

  const applyPaste = (tid) => {
    const text = (pasteText[tid]||"").trim();
    if (!text) { setPasteErr(e=>({...e,[tid]:"Nothing to import."})); return; }
    const players = parseRosterPaste(text);
    if (!players.length) {
      setPasteErr(e=>({...e,[tid]:"No valid rows. Copy data rows only — do not include the header row."}));
      return;
    }
    const limit = maxPlayers;
    setPasteErr(e=>({...e,[tid]: players.length>limit?`Only first ${limit} of ${players.length} rows imported.`:""}));
    setTeams(p => p.map(t=>t.id===tid?{...t,players:players.slice(0,limit)}:t));
    setPasteOpen(o=>({...o,[tid]:false}));
    setPasteText(tx=>({...tx,[tid]:""}));
  };

  const form = { teams, days, sameSchedule, startDate, division, finalsTeams };

  // Step 1 -> 5: check the basics, then show the review screen
  const handleReview = () => {
    if (!email)     { alert("Please enter your email address."); return; }
    if (!startDate) { alert("Please enter the tournament start date."); return; }
    const overMax = teams.find(t => t.players.length > maxPlayers);
    if (overMax) { alert(`${overMax.name.trim() || "A team"} has ${overMax.players.length} players. The maximum for ${showWomensDiv ? `Women's Division ${womensDiv}` : division}${qldNorms ? " (QLD State Titles)" : ""} is ${maxPlayers}.`); return; }
    setStep(5);
    window.scrollTo(0,0);
  };

  const handleSubmit = useCallback(async () => {
    setStep(2);
    try {
      const data = await callApi({
        tournamentName:tourneyName, startDate, email, division,
        teams:buildTeamsPayload(teams, days, sameSchedule),
        finalsTeams: Math.min(finalsTeams, teams.length), ladderSystem, qldNorms,
        ...(showWomensDiv ? { womensDiv } : {}),
      });
      setSheetUrl(data.url);
      setStep(3);
    } catch(err) {
      setErrMsg(err.message);
      setStep(4);
    }
  }, [tourneyName, startDate, email, division, days, teams, sameSchedule, finalsTeams, ladderSystem, qldNorms, showWomensDiv, womensDiv]);

  // ── Step screens ───────────────────────────────────────────────────────────
  if (step===2) return (
    <div style={{minHeight:"100vh",background:"#0a1628",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:24,fontFamily:"Georgia,serif"}}>
      <div style={{fontSize:"3rem",animation:"spin 2s linear infinite"}}>⚾</div>
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
      <div style={{color:"#c8a84b",fontSize:"1.2rem",fontWeight:"bold",letterSpacing:"0.1em"}}>CREATING YOUR SPREADSHEET</div>
      <div style={{color:"#8fa8c8",fontSize:"0.88rem"}}>Building sheets, applying formatting, sharing to {email}…</div>
    </div>
  );

  if (step===3) return (
    <div style={{minHeight:"100vh",background:"#0a1628",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:20,fontFamily:"Georgia,serif",padding:24,textAlign:"center"}}>
      <div style={{fontSize:"3rem"}}>✅</div>
      <div style={{color:"#c8a84b",fontSize:"1.4rem",fontWeight:"bold",letterSpacing:"0.08em"}}>YOUR SHEET IS READY</div>
      <div style={{color:"#8fa8c8",fontSize:"0.9rem",maxWidth:480,lineHeight:1.7}}>
        Spreadsheet created and shared to <strong style={{color:"#c8a84b"}}>{email}</strong>.
        Check your inbox for the link, or open it directly below.
      </div>

      <a href={sheetUrl} target="_blank" rel="noreferrer" style={{
        display:"inline-block",marginTop:4,padding:"14px 36px",borderRadius:8,
        background:"linear-gradient(135deg,#c8a84b,#a07830)",color:"#0a1628",
        fontWeight:"bold",fontSize:"1rem",textDecoration:"none",letterSpacing:"0.06em",
      }}>⚾ Open Spreadsheet</a>

      <div style={{
        background:"rgba(200,168,75,0.08)", border:"1px solid rgba(200,168,75,0.25)",
        borderRadius:10, padding:"16px 20px", maxWidth:480,
        fontSize:"0.82rem", color:"#c8d8e8", lineHeight:1.8, textAlign:"left",
      }}>
        <strong style={{color:"#c8a84b", display:"block", marginBottom:6}}>📁 To make yourself the owner:</strong>
        Open the spreadsheet, then go to <strong style={{color:"#e8dcc8"}}>File → Make a copy</strong>.
        Your copy will be fully owned by you in your Google Drive and you can rename or move it as needed.
        <div style={{marginTop:8,color:"#c8a84b"}}>
          🏆 Made a copy? Share it as Editor with the account named in your email, then use Existing Tracker → Load → Turn On Auto-Update so its Ladder updates. Enter results in one sheet only.
        </div>
      </div>

      <div style={{display:"flex",gap:12,marginTop:4,flexWrap:"wrap",justifyContent:"center"}}>
        <button style={{...btn("ghost"),padding:"10px 24px"}} onClick={()=>setStep(1)}>
          ✏️ Edit &amp; Update This Tracker
        </button>
        <button style={{
          padding:"10px 24px", borderRadius:6, border:"1px solid rgba(200,80,80,0.4)",
          cursor:"pointer", fontWeight:"bold", fontSize:"0.88rem",
          background:"rgba(180,50,50,0.15)", color:"#e08080", fontFamily:"inherit",
        }} onClick={()=>{
          // Reset all form state for a fresh tracker
          setTourneyName("Tournament 2025");
          setStartDate("");
          setEmail("");
          setDivision("JL");
          setNumDays(3);
          setFinalsTeams(4);
          setLadderSystem(defaultLadderSystem("JL"));
          setQldNorms(false);
          setWomensDiv(1);
          setDays([emptyDay(0),emptyDay(1),emptyDay(2)]);
          setTeams([emptyTeam(3),emptyTeam(3)]);
          setSameSchedule(true);
          setSheetUrl("");
          setErrMsg("");
          setStep(1);
        }}>
          🗑️ Start New (Clear All)
        </button>
      </div>
      <div style={{fontSize:"0.72rem",color:"#5a7a9a",maxWidth:420}}>
        <strong style={{color:"#8fa8c8"}}>Edit &amp; Update</strong> — goes back to the form with all your current details intact so you can make changes and generate an updated sheet.
        <br/>
        <strong style={{color:"#8fa8c8"}}>Start New</strong> — clears everything and starts a blank tracker from scratch.
      </div>
    </div>
  );

  if (step===5) {
    const payload = buildTeamsPayload(teams, days, sameSchedule);
    const warnings = reviewWarnings(form);
    const row = (k,v) => (
      <div style={{display:"grid",gridTemplateColumns:"170px 1fr",gap:10,padding:"6px 0",borderBottom:"1px solid rgba(200,168,75,0.1)"}}>
        <span style={{color:"#8fa8c8"}}>{k}</span><span style={{color:"#e8dcc8"}}>{v}</span>
      </div>
    );
    const sched = (t) => t.days.map(d=>`${d.label} ${d.games}`).join(" · ");
    const allSame = payload.every(t=>sched(t)===sched(payload[0]));
    return (
      <div style={{minHeight:"100vh",background:"#0a1628",fontFamily:"Georgia,serif",color:"#e8dcc8",padding:"32px 20px 80px"}}>
        <div style={{maxWidth:760,margin:"0 auto"}}>
          <div style={{textAlign:"center",color:"#c8a84b",fontSize:"1.3rem",fontWeight:"bold",letterSpacing:"0.08em",marginBottom:6}}>CHECK BEFORE CREATING</div>
          <div style={{textAlign:"center",color:"#8fa8c8",fontSize:"0.86rem",marginBottom:20}}>Fixing these later means rebuilding tabs mid-tournament. Take a minute to check them now.</div>

          <div style={sec}>
            <div style={secT}>📋 Summary</div>
            <div style={{fontSize:"0.86rem"}}>
              {row("Tournament", tourneyName)}
              {row("Division", (showWomensDiv ? `Women's Division ${womensDiv}` : DIVISION_NAMES[division]) + (qldNorms ? " · QLD State Titles (BQ norms)" : ""))}
              {row("Days", days.map((d,i)=>`${d.label}`).join(", ") + `  (from ${startDate})`)}
              {row("Games per day", allSame ? `${sched(payload[0])}  -  same for every team` : "Different per team - see below")}
              {row("Teams", `${payload.length}`)}
              {row("Ladder", `${LADDER_SYSTEMS[ladderSystem]} · ${finalsTeams ? `top ${Math.min(finalsTeams,payload.length)} to finals` : "no finals line"}`)}
              {row("Shared to", email)}
            </div>
            <div style={{marginTop:14}}>
              {payload.map(t=>(
                <div key={t.name} style={{fontSize:"0.8rem",color:"#c8d8e8",padding:"3px 0"}}>
                  <strong style={{color:"#c8a84b"}}>{t.name}</strong> - {t.players.length} player{t.players.length===1?"":"s"}{allSame ? "" : `  ·  ${sched(t)}`}
                </div>
              ))}
            </div>
          </div>

          <div style={sec}>
            <div style={secT}>{warnings.length ? `⚠️ ${warnings.length} thing${warnings.length===1?"":"s"} to check` : "✅ Nothing looks wrong"}</div>
            {warnings.length ? (
              <ul style={{margin:0,paddingLeft:20,fontSize:"0.84rem",lineHeight:1.7,color:"#f0c080"}}>
                {warnings.map((w,i)=><li key={i}>{w}</li>)}
              </ul>
            ) : (
              <div style={{fontSize:"0.84rem",color:"#a8e0b8"}}>Schedules add up, every team has players, and day names match the start date.</div>
            )}
          </div>

          <div style={{display:"flex",gap:12,justifyContent:"center",marginTop:24,flexWrap:"wrap"}}>
            <button style={{...btn("ghost"),padding:"12px 28px"}} onClick={()=>setStep(1)}>← Back and Fix</button>
            <button style={{...btn(),padding:"12px 28px"}} onClick={handleSubmit}>
              {warnings.length ? "⚾ Create Anyway" : "⚾ Looks Right - Create"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step===4) return (
    <div style={{minHeight:"100vh",background:"#0a1628",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:20,fontFamily:"Georgia,serif",padding:24,textAlign:"center"}}>
      <div style={{fontSize:"3rem"}}>❌</div>
      <div style={{color:"#e05050",fontSize:"1.2rem",fontWeight:"bold"}}>Something went wrong</div>
      <div style={{color:"#8fa8c8",fontSize:"0.88rem",maxWidth:440,background:"rgba(200,80,80,0.1)",border:"1px solid rgba(200,80,80,0.3)",borderRadius:8,padding:"12px 16px"}}>{errMsg}</div>
      <button style={btn()} onClick={()=>setStep(1)}>← Try Again</button>
    </div>
  );

  // ── Main form ──────────────────────────────────────────────────────────────
  return (
    <div style={{minHeight:"100vh",background:"#0a1628",fontFamily:"Georgia,serif",color:"#e8dcc8",paddingBottom:80}}>
      <div style={{background:"linear-gradient(135deg,#0a1628 0%,#1a2f4e 50%,#0d2040 100%)",borderBottom:"3px solid #c8a84b",padding:"36px 32px 28px",textAlign:"center"}}>
        <div style={{fontSize:"2.2rem",marginBottom:6}}>⚾</div>
        <h1 style={{margin:"0 0 6px",fontSize:"2rem",fontWeight:"bold",color:"#c8a84b",letterSpacing:"0.1em",textTransform:"uppercase"}}>Tournament Participation Tracker</h1>
        <p style={{margin:0,color:"#8fa8c8",fontSize:"0.88rem"}}>
          {mode==="existing"
            ? "Add players or a ladder to a tracker you've already created."
            : "Fill in the details and we'll build your Google Sheet - ready to open straight away."}
        </p>
        <div style={{display:"inline-flex",gap:6,marginTop:18,background:"rgba(255,255,255,0.05)",borderRadius:8,padding:4}}>
          {[["new","⚾ New Tracker"],["existing","🔗 Existing Tracker"]].map(([k,label])=>(
            <button key={k} onClick={()=>setMode(k)} style={{
              ...btn(mode===k?"gold":"ghost"), padding:"8px 18px", border:"none",
            }}>{label}</button>
          ))}
        </div>
      </div>

      <div style={{maxWidth:980,margin:"0 auto",padding:"0 20px"}}>
      {mode==="existing" ? <ExistingTracker/> : <>

        {/* ── Combined Tournament Details + Days ─────────────────────────── */}
        <div style={sec}>
          <div style={secT}>⚙️ Tournament Details</div>

          {/* Row 1: name, date, email, division */}
          <div style={{display:"grid",gridTemplateColumns:"2fr 1fr 1fr",gap:12,marginBottom:12}}>
            <div>
              <label style={lbl}>Tournament Name</label>
              <input style={inp} value={tourneyName} onChange={e=>setTourneyName(e.target.value)} placeholder="e.g. National Championship 2025"/>
            </div>
            <div>
              <label style={lbl}>Start Date</label>
              <input style={inp} type="date" value={startDate} onChange={e=>handleStartDate(e.target.value)}/>
              <div style={sub}>Day names fill automatically from this date</div>
            </div>
            <div>
              <label style={lbl}>Your Email</label>
              <input style={inp} type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/>
              <div style={sub}>Spreadsheet shared to this address</div>
            </div>
          </div>

          <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:12,marginBottom:16}}>
            <div>
              <label style={lbl}>Competition Division</label>
              <select style={sel} value={division} onChange={e=>{setDivision(e.target.value); setLadderSystem(defaultLadderSystem(e.target.value, qldNorms));}}>
                {DIVISIONS.map(d=><option key={d} value={d}>{DIVISION_NAMES[d]}</option>)}
              </select>
              <div style={{...sub, color:"#8fa8c8", marginTop:6}}>{DIVISION_INFO[division]}</div>
            </div>
            <div>
              <label style={lbl}>Teams Advancing to Finals</label>
              <input style={inp} type="number" min={0} max={teams.length} value={finalsTeams}
                onChange={e=>setFinalsTeams(Math.max(0, Math.min(20, Number(e.target.value)||0)))}/>
              <div style={sub}>Top teams on the ladder are seeded for finals. Set by the tournament director before play starts.</div>
            </div>
          </div>

          <div style={{marginBottom:16}}>
            <label style={{...lbl, display:"flex", alignItems:"center", gap:8, cursor:"pointer"}}>
              <input type="checkbox" checked={qldNorms}
                onChange={e=>{setQldNorms(e.target.checked); setLadderSystem(defaultLadderSystem(division, e.target.checked));}}/>
              Queensland State Titles (BQ Technical Norms)
            </label>
            <div style={sub}>
              {qldNorms
                ? (division==="AWC" || division==="AYWC"
                    ? "BQ norms apply first, then Australian norms: 14-player rosters, BQ ranking (head-to-head, then runs allowed)"+
                      (division==="AWC" ? ", and players 17+ pitch on the BQ Open table (max 120, 106+ pitches = 5 days rest)." : ".")
                    : "BQ norms apply first, then Australian / Little League rules. For this division BQ follows the same rules, so only the instructions change.")
                : "Tick for BQ State Titles. BQ Technical Norms then apply first, and Australian norms cover anything BQ does not."}
            </div>
            {showWomensDiv && (
              <div style={{marginTop:12}}>
                <label style={lbl}>Women's Division</label>
                <select style={sel} value={womensDiv} onChange={e=>setWomensDiv(Number(e.target.value))}>
                  <option value={1}>Division 1 - 15+, 7 innings or 2 hours</option>
                  <option value={2}>Division 2 - 14+, 6 innings or 1 hr 45 min, max 6 runs an inning (innings 1-3)</option>
                </select>
                <div style={sub}>BQ Women's Technical Norms 12, 23-25. Pitch limits follow each player's age in both divisions.</div>
              </div>
            )}
          </div>

          <div style={{marginBottom:16}}>
            <label style={lbl}>Ladder Rules</label>
            <select style={sel} value={ladderSystem} onChange={e=>setLadderSystem(e.target.value)}>
              {Object.entries(LADDER_SYSTEMS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
            <div style={sub}>
              {ladderSystem==="BQ"
                ? "Ranked on points (win 2, draw 1, loss 0, abandoned 0). Ties: head-to-head, then fewest runs allowed between the tied teams, then runs allowed against the highest-ranked teams (BQ Technical Norms)."
                : ladderSystem==="PCT"
                ? "Ranked on points % (points ÷ 2 × games with an official result). Head-to-head is not used. Enter innings batted for each team on the Results tab."
                : "Ranked on points (win 2, draw 1, loss 0). Ties: head-to-head, then runs-allowed ratio (Little League pool play rules)."}
            </div>
          </div>

          {/* Divider */}
          <div style={divider}/>

          {/* Days sub-section */}
          <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:14}}>
            <div style={{...secT,margin:0,fontSize:"0.82rem"}}>📅 Tournament Days</div>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <label style={{...lbl,margin:0,whiteSpace:"nowrap"}}>Number of days:</label>
              <input style={{...inp,width:65}} type="number" min={1} max={10} value={numDays}
                onChange={e=>setDayCount(e.target.value)}/>
            </div>
            {!startDate && <div style={{...sub,color:"#c8a84b",fontSize:"0.72rem"}}>
              ⚠️ Set a start date above to auto-fill day names
            </div>}
          </div>

          <label style={{...lbl, display:"flex", alignItems:"center", gap:8, cursor:"pointer", marginBottom:10}}>
            <input type="checkbox" checked={sameSchedule} onChange={e=>toggleSameSchedule(e.target.checked)}/>
            Every team plays the same number of games each day
          </label>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(190px,1fr))",gap:7}}>
            {days.map((d,i)=>(
              <div key={d.id} style={{
                background:"rgba(200,168,75,0.06)", border:"1px solid rgba(200,168,75,0.18)",
                borderRadius:7, padding:"8px 12px",
                display:"flex", flexWrap:"wrap", alignItems:"center", gap:8,
              }}>
                <span style={{color:"#c8a84b",fontWeight:"bold",fontSize:"0.78rem",minWidth:44}}>Day {i+1}</span>
                <select style={{...sel,padding:"5px 7px",fontSize:"0.8rem",flex:1}} value={d.label}
                  onChange={e=>updateDay(i,"label",e.target.value)}>
                  {DAYS_OF_WEEK.map(dn=><option key={dn}>{dn}</option>)}
                </select>
                {sameSchedule && (
                  <select style={{...sel,padding:"5px 7px",fontSize:"0.8rem",width:"100%"}} value={d.games||1}
                    onChange={e=>updateDay(i,"games",Number(e.target.value))}>
                    <option value={1}>1 Game</option>
                    <option value={2}>2 Games</option>
                  </select>
                )}
              </div>
            ))}
          </div>
          <div style={sub}>{sameSchedule
            ? "Set the games for each day once here. Untick only if some teams play a different number of games on a day."
            : "Each team's games per day are set in its card below. The review step flags any team that differs from the rest."}</div>
        </div>

        {/* ── Teams ─────────────────────────────────────────────────────── */}
        <div style={sec}>
          <div style={secT}>🧢 Teams ({teams.length}/20)</div>

          {teams.map((team,ti)=>(
            <div key={team.id} style={card}>
              <div style={{display:"grid",gridTemplateColumns:"1fr auto",gap:10,marginBottom:14,alignItems:"end"}}>
                <div>
                  <label style={lbl}>Team Name</label>
                  <input style={inp} value={team.name} onChange={e=>updateTeam(team.id,"name",e.target.value)} placeholder={`Team ${ti+1}`}/>
                </div>
                {teams.length>1&&
                  <button style={{...btn("danger"),padding:"8px 12px"}} onClick={()=>removeTeam(team.id)}>✕ Remove</button>}
              </div>

              {/* Games per day (only when teams have their own schedules) */}
              {!sameSchedule && <div style={{marginBottom:14}}>
                <div style={{fontSize:"0.76rem",color:"#c8a84b",fontWeight:"bold",marginBottom:7,letterSpacing:"0.05em"}}>GAMES PER DAY</div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(155px,1fr))",gap:6}}>
                  {days.map((d,i)=>{
                    const sched=team.schedule&&team.schedule.find(s=>s.dayIdx===i);
                    const games=sched?sched.games:1;
                    return (
                      <div key={i} style={{
                        background:"rgba(200,168,75,0.05)",border:"1px solid rgba(200,168,75,0.14)",
                        borderRadius:6,padding:"5px 10px",display:"flex",alignItems:"center",gap:7,
                      }}>
                        <span style={{color:"#8fa8c8",fontSize:"0.76rem",flex:1}}>{d.label}</span>
                        <select style={{...sel,width:88,padding:"3px 6px",fontSize:"0.76rem"}} value={games}
                          onChange={e=>updateSchedule(team.id,i,Number(e.target.value))}>
                          <option value={1}>1 Game</option>
                          <option value={2}>2 Games</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>}

              {/* Paste roster */}
              <div style={{marginBottom:10}}>
                <button style={{...btn("ghost"),fontSize:"0.76rem",padding:"5px 12px"}}
                  onClick={()=>setPasteOpen(o=>({...o,[team.id]:!o[team.id]}))}>
                  {pasteOpen[team.id]?"▲ Hide Paste":"📋 Paste Roster from Spreadsheet"}
                </button>
              </div>

              {pasteOpen[team.id]&&(
                <div style={{background:"rgba(200,168,75,0.06)",border:"1px solid rgba(200,168,75,0.2)",borderRadius:8,padding:"12px",marginBottom:12}}>
                  <div style={{fontSize:"0.76rem",color:"#8fa8c8",marginBottom:8,lineHeight:1.7}}>
                    Copy rows from Excel or Google Sheets — columns:&nbsp;
                    <strong style={{color:"#c8a84b"}}>Surname · First Name · # · Date of Birth</strong>
                    <br/><span style={{color:"#f08060"}}>⚠️ Data rows only — do not include the header row.</span>
                    <br/><span style={{color:"#5a7a9a"}}>Replaces current roster. Max {maxPlayers} players for {division}.</span>
                  </div>
                  <textarea style={{...inp,fontFamily:"monospace",fontSize:"0.78rem",minHeight:90,resize:"vertical",marginBottom:8}}
                    placeholder={"Smith\tJohn\t7\t15/04/2013\nJones\tMike\t12\t22/09/2012"}
                    value={pasteText[team.id]||""} onChange={e=>setPasteText(tx=>({...tx,[team.id]:e.target.value}))}/>
                  {pasteErr[team.id]&&<div style={{fontSize:"0.76rem",color:"#f08080",marginBottom:8}}>{pasteErr[team.id]}</div>}
                  <div style={{display:"flex",gap:8}}>
                    <button style={btn()} onClick={()=>applyPaste(team.id)}>✓ Import</button>
                    <button style={btn("ghost")} onClick={()=>{
                      setPasteOpen(o=>({...o,[team.id]:false}));
                      setPasteText(tx=>({...tx,[team.id]:""}));
                      setPasteErr(e=>({...e,[team.id]:""}));
                    }}>Cancel</button>
                  </div>
                </div>
              )}

              {/* Player column headers */}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 55px 115px 28px",gap:6,marginBottom:4,paddingBottom:4,borderBottom:"1px solid rgba(200,168,75,0.15)"}}>
                {["Surname","First Name","#","Date of Birth",""].map((h,i)=>(
                  <span key={i} style={{fontSize:"0.7rem",color:"#5a7a9a"}}>{h}</span>
                ))}
              </div>

              {/* Players */}
              {team.players.map(pl=>(
                <div key={pl.id} style={{display:"grid",gridTemplateColumns:"1fr 1fr 55px 115px 28px",gap:6,marginBottom:5,alignItems:"end"}}>
                  <input style={inp} placeholder="Surname" value={pl.surname} onChange={e=>updatePlayer(team.id,pl.id,"surname",e.target.value)}/>
                  <input style={inp} placeholder="First name" value={pl.firstName} onChange={e=>updatePlayer(team.id,pl.id,"firstName",e.target.value)}/>
                  <input style={inp} placeholder="#" value={pl.number} onChange={e=>updatePlayer(team.id,pl.id,"number",e.target.value)}/>
                  <input style={{...inp,fontSize:"0.78rem"}} type="date" value={pl.dob} onChange={e=>updatePlayer(team.id,pl.id,"dob",e.target.value)}/>
                  <button style={{...btn("danger"),padding:"6px 8px",fontSize:"0.78rem"}} onClick={()=>removePlayer(team.id,pl.id)}>✕</button>
                </div>
              ))}

              {team.players.length<maxPlayers&&
                <button style={{...btn("ghost"),marginTop:8,fontSize:"0.76rem"}} onClick={()=>addPlayer(team.id)}>+ Add Player</button>}
              <div style={{fontSize:"0.7rem",color:"#5a7a9a",marginTop:6}}>{team.players.length}/{maxPlayers} players</div>
            </div>
          ))}

          {/* Add Team at bottom */}
          {teams.length<20&&(
            <div style={{textAlign:"center",marginTop:4,marginBottom:8}}>
              <button style={{...btn("ghost"),padding:"10px 28px"}} onClick={addTeam}>+ Add Team</button>
            </div>
          )}
        </div>

        {/* Submit */}
        <div style={{textAlign:"center",marginTop:28}}>
          <button style={{...btn(),padding:"15px 48px",fontSize:"1rem",letterSpacing:"0.08em"}} onClick={handleReview}>
            ⚾ Review &amp; Create
          </button>
          <div style={{color:"#5a7a9a",fontSize:"0.78rem",marginTop:10}}>
            Your sheet will be created in Google Drive and shared to your email address.
          </div>
        </div>
      </>}

      </div>
    </div>
  );
}
