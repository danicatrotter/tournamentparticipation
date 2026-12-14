// Review step for a new tracker: the payload that will be sent, and warnings
// about likely set-up mistakes. Pure functions (tested by src/pages/review.test.mjs).

export const DAYS_OF_WEEK = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

// Day names from a start date (YYYY-MM-DD), one per tournament day
export const getDayLabels = (startDateStr, count) => {
  if (!startDateStr) return Array.from({length:count},(_,i)=>DAYS_OF_WEEK[i%7]);
  const [y,m,d] = startDateStr.split("-").map(Number);
  return Array.from({length:count}, (_,i) => {
    const day = new Date(Date.UTC(y, m-1, d+i)).getUTCDay();   // 0 = Sunday
    return DAYS_OF_WEEK[day===0 ? 6 : day-1];
  });
};

const named = (p) => String(p.surname||"").trim() || String(p.firstName||"").trim();

// Games a team plays on day i
export const teamGames = (team, i, days, sameSchedule) => {
  if (sameSchedule) return Number(days[i]?.games) || 1;
  const s = team.schedule && team.schedule.find(x=>x.dayIdx===i);
  return s ? s.games : 1;
};

// Teams as sent to the Apps Script. Player rows with no name are left out.
export const buildTeamsPayload = (teams, days, sameSchedule) => teams.map((t,ti) => ({
  name: String(t.name||"").trim() || `Team ${ti+1}`,
  days: days.map((d,i) => ({ label:d.label, games:teamGames(t,i,days,sameSchedule) })),
  players: t.players.filter(named).map(p => ({
    surname:   String(p.surname||"").trim(),
    firstName: String(p.firstName||"").trim(),
    number:    String(p.number||"").trim(),
    dob:       p.dob || "",
  })),
}));

const ageOn = (dob, startDate) => {
  const [by,bm,bd] = dob.split("-").map(Number), [sy,sm,sd] = startDate.split("-").map(Number);
  return sy - by - ((sm < bm || (sm===bm && sd < bd)) ? 1 : 0);
};

// Likely mistakes, in plain words. form: {teams, days, sameSchedule, startDate, division, finalsTeams}
export const reviewWarnings = (form) => {
  const { teams, days, sameSchedule, startDate, division, finalsTeams } = form;
  const out = [];
  const payload = buildTeamsPayload(teams, days, sameSchedule);

  // Every game needs two teams: an odd number of team-games on a day is a wrong schedule
  days.forEach((d,i) => {
    const total = payload.reduce((n,t)=>n+t.days[i].games, 0);
    if (total % 2) out.push(`${d.label}: ${total} team-games are scheduled. Every game has two teams, so this should be an even number - one team's games for ${d.label} are probably wrong.`);
  });

  // Different schedules (only possible when each team is set separately)
  if (!sameSchedule && payload.length > 1) {
    const key = (t) => t.days.map(d=>d.games).join(",");
    const counts = {};
    payload.forEach(t => { counts[key(t)] = (counts[key(t)]||0)+1; });
    const common = Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
    payload.filter(t=>key(t)!==common).forEach(t => {
      const diff = t.days.map((d,i)=> d.games!==Number(common.split(",")[i]) ? `${d.label} ${d.games} game${d.games===1?"":"s"}` : null).filter(Boolean);
      out.push(`${t.name} has a different schedule from most teams (${diff.join(", ")}). Check this is right.`);
    });
  }

  // Day names that don't follow on from the start date
  if (startDate) {
    const expect = getDayLabels(startDate, days.length);
    days.forEach((d,i) => {
      if (d.label !== expect[i]) out.push(`Day ${i+1} is labelled ${d.label}, but counting from the start date it is ${expect[i]}.`);
    });
  }

  // Team names
  const seen = {};
  teams.forEach((t,ti) => {
    const name = String(t.name||"").trim();
    if (!name) out.push(`Team ${ti+1} has no name, so its tab will be called "Team ${ti+1}".`);
    const k = (name || `Team ${ti+1}`).toLowerCase();
    if (seen[k]) out.push(`Two teams are called "${name}". The second will be renamed "${name} (2)".`);
    seen[k] = true;
  });

  // Rosters
  const noDobRule = division==="AWC" ? "treated as 18 or over (no limits outside QLD; Open table at QLD)"
    : "given the division's default age for pitching rules";
  payload.forEach((t,ti) => {
    const blank = teams[ti].players.length - t.players.length;
    if (!t.players.length) out.push(`${t.name} has no players.`);
    else if (blank > 0) out.push(`${t.name}: ${blank} empty player row${blank===1?"":"s"} will be left out.`);
    const noDob = t.players.filter(p=>!p.dob).length;
    if (noDob) out.push(`${t.name}: ${noDob} player${noDob===1?" has":"s have"} no date of birth - ${noDobRule}.`);
    const nums = {};
    t.players.forEach(p => {
      if (!p.number) return;
      if (nums[p.number]) out.push(`${t.name}: number ${p.number} is used twice (${nums[p.number]} and ${p.firstName} ${p.surname}).`);
      nums[p.number] = `${p.firstName} ${p.surname}`.trim();
    });
    if (startDate) t.players.forEach(p => {
      if (!p.dob) return;
      const age = ageOn(p.dob, startDate);
      if (age < 8 || age > 70) out.push(`${t.name}: ${p.firstName} ${p.surname}'s date of birth (${p.dob}) makes them ${age} - check it.`);
    });
  });

  if (finalsTeams > payload.length) out.push(`${finalsTeams} teams advance to finals, but there are only ${payload.length} teams.`);
  return out;
};
