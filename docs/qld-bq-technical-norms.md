# Queensland State Titles (BQ Technical Norms)

Ticking **Queensland State Titles (BQ Technical Norms)** on the form stores
`cfg.qldNorms = true`. BQ norms then apply first; anything BQ does not change
falls back to the Australian (BA) norms or Little League rules the tracker already uses.

Sources: BQ Tournament Technical Norms - Women's (Nov 2025, v12) and Youth (Mar 2026, v13).

## What changes, by tracker division

| Tracker division | BQ event | Changes when ticked |
|---|---|---|
| LL, IL, JL, SL | LL pathway State Titles | None to formulas or ladder (BQ follows Little League rules). Instructions note it. |
| AYWC | Youth Women (Youth norms) | Roster max 14 (33). BQ ladder. Instructions: age rule (12.8), 7 innings / 2 hrs, run rules, 4-run limit. |
| AWC | Women's State Titles (Women's norms) | Roster max 14 (8.4). BQ ladder. Players 17+ on the Open pitching table. Pitcher/catcher rule under 18 only. |
| AYC U16, AYC U18 | No BQ equivalent | Nothing changes (Australian norms). |

## Women's Division 1 and 2 (`cfg.womensDiv`)

With AWC + QLD ticked, the form asks for the Women's Division. Titles show "Women's Div 1/2".

| | Division 1 | Division 2 |
|---|---|---|
| Age (12.1) | 15 before the tournament | 14 before the tournament |
| Game length (23) | 7 innings or 2 hours | 6 innings or 1 hr 45 min |
| Run limit (24.1) | None | Max 6 runs an inning, innings 1-3 |
| Players with no DOB | Treated as over 18 (Open table) | Treated as over 18 (Open table) |

Division 2 uses 6 regulation innings if a ladder rule set that needs innings is chosen. Rosters (12-14),
pitching tables and the BQ ladder are the same for both. The run limit is in the instructions only.

## Pitching - Women's 35.1 / 35.9

| Assignment | 13-16 (max 95) | Open 17+ (max 120) | Rest from pitching |
|---|---|---|---|
| Short | 1-30 | 1-30 | 0 |
| Moderate | 31-45 | 31-45 | 1 day |
| Substantial | 46-60 | 46-60 | 2 days |
| Major | 61-75 | 61-80 | 3 days |
| Maximum | 76+ | 81-105 | 4 days |
| | | 106+ | 5 days |

- Before BQ, the tracker treated AWC players 18+ as having no limits. Under BQ they use the Open table.
- One pitching outing per day (35.12). Any pitch is an assignment (BA 17.7): the tracker treats Start or P above 0 as pitched.
- Three consecutive days (35.9, all ages): the 3rd consecutive day may only be a Short. STATUS shows "Short only" on that day and ⚠️ Review if Start goes past 30.
  The 4th day is rest from pitching AND catching: "⛔ Rest, no catching", C cell black.
- Day after a Moderate, Substantial or Major (35.9, all ages): no catching. "⛔ Rest, no catching", C cell black.
  The rest starts straight away (ruling, Dec 2026): game 2 the same day is "⛔ No pitch or catch", and the same after a Short on the 3rd consecutive day.
- Maximum (35.10, all ages): DH/PH/PR only for one day's rest, starting with game 2 the same day ("⛔ DH/PH/PR only") and the next day ("⛔ Rest, DH/PH/PR only"). C cell black.
- Pitcher/catcher (36, under 18 only): 4+ innings caught in the day (games 1 and 2 added together) means no pitching that day; more than a Short assignment means no catching that day.
  The tracker shows ⛔ No pitching after 4+ innings caught, blacks out that day's C cells once a game's Start reaches 31, and flags catching after that as ⚠️ Review.
  Under 18s with a Substantial or more (46+) in game 1 are DH/PH/PR only in game 2 (BA 17.2.2).
- Players 18+ (and players with no DOB, treated as 18+): no same-day pitcher/catcher rule, matching BA Technical Norms V4.1 18.1 ("Exception - any player 18 or over at AWC").
  The BQ 35.9 / 35.10 rest from catching still applies to them, from game 2 the same day.
- ⛔ No pitching (formerly "⛔ Ineligible") only stops pitching in that game; catching is shown by the C cell.
- Not automated (instructions only): rest carrying into the next BQ tournament.
- Every rule above has a regression test in `apps-script/StatusRules.test.js` (run by `npm test`).

## Ladder - rule set "BQ" (Women's 31-32, Youth 29.2)

- Points: win 2, tie 1, loss or abandoned 0. Teams rank on points.
- If any game was abandoned (No Result), teams rank on points % first, then points (Women's 32.5).
- Ties, applied to the tied group and again to each smaller group it splits into:
  1. **Head-to-head**: points earned in the games between the tied teams.
  2. **Fewest runs allowed in the games between the tied teams**. This step is used only
     when every tied team has played at least one of the others. The lowest goes above;
     the rest go back to step 1.
  3. **Runs allowed against the highest-ranked other team**, then the next, and so on.
     Only teams that every tied team played are counted. The rest go back to step 1.
  4. Still tied: the Tournament Director decides (marked ⚠️).
- Innings are not used.

### Our interpretations (check with the Tournament Director)

- "Head-to-head" for 3+ teams = a mini-ladder of the games between them.
- Step 3 uses the provisional ladder order to find the "highest ranked team".
- The 32.5 percentage method's "head-to-head against teams above/below" uses the same tie procedure as above.
