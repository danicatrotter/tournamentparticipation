# Tournament Participation Tracker

Baseball tournament tracker. The React form (Vite, deployed on Vercel) collects
the tournament setup and posts it to `api/create-sheet.js`, which forwards it to
a Google Apps Script web app (`APPS_SCRIPT_URL`). The Apps Script builds the
Google Sheet.

- `src/pages/tracker.jsx`: the whole web form (single component, inline styles).
- `api/create-sheet.js`: Vercel function, passes the payload through to Apps Script
  (adds `siteUrl`, this site's address).
- `api/ladder.js`: GET `?id=` target of each Ladder's "Recalculate ladder" link.
  Goes through the site so it always reaches the current `APPS_SCRIPT_URL`; the
  sheet stores `cfg.siteUrl` and the link redraws itself when the tracker is loaded.
- `apps-script/Code.gs`: sheet builder (pitch counts, rest days, eligibility
  STATUS formulas, instructions tab). The repo copy is the source of truth.
- `apps-script/loader/Code.gs`: the only file in the Apps Script project. Downloads
  `apps-script/combined/Code.gs` from GitHub main (checked every 5 minutes, stored in
  Script Properties, bad code never switched to) and runs it, so merges go live
  without pasting. Tested by `Loader.test.js`. Every function Google calls by name
  (doPost, doGet, trigger handlers) needs an entry point in the loader.
  POST `{"action":"updateNow"}` to go live at once. See `docs/updating-apps-script.md`.
- `apps-script/combined/Code.gs`: GENERATED one-file copy of all the Apps Script code
  (`npm run bundle`, `scripts/bundle-apps-script.mjs`). Always run `npm run bundle`
  after changing any .gs file; `Bundle.test.mjs` fails if it is stale.
  `appsscript.json` is pasted by hand only when it changes.
- `apps-script/Ladder.gs`: Results tab, Ladder tab, both ladder rule sets,
  finals seeding, edit trigger. Ranking core is pure JS, tested by `npm test`.
- `apps-script/ExistingSheets.gs`: tools for already-created sheets (list teams,
  add players with full formulas, add a ladder to an old tracker, rename a team).
  Team names are matched by name in the config, Results rows and Ladder, so a
  rename must go through `renameTeam` (tested in `TeamRename.test.js`).
  `setGamesPerDay` rebuilds a team tab for a corrected schedule, moving every
  entry to its day and game (tested in `GamesPerDay.test.js`).
- `src/pages/existing.jsx`: "Existing Tracker" screen; `src/pages/shared.js`:
  shared styles and helpers.
- `src/pages/review.mjs`: the review step shown before a tracker is created
  (summary + likely set-up mistakes, e.g. an odd number of team-games on a day).
  Tested by `src/pages/review.test.mjs`.
- Protection: every team tab, Results, Ladder and the setup tab get one
  warning-only sheet protection (`warnProtect`, `PROTECT_NOTE`); entry cells are
  left free. Rebuilt by every tool that changes a tab (`Protection.test.js`).

## Ladder rule sets (chosen per tournament, `cfg.ladderSystem`)

- **LL** (default for LL/IL/JL/SL): Little League pool play rules, below.
- **PCT** (default for AYC U16/U18, AWC, AYWC): rank on points % = points ÷
  (2 × games with an official result) × 100; ties by runs allowed per inning
  defended (lower), then TQB (higher), then coin toss. No head-to-head. Uses
  official-result runs and completed innings (whole turns at bat; a turn ended
  by the run cap counts, partial turns are left out), entered per team. Can be
  switched on an existing tracker (keeps results). Full text:
  `docs/points-percentage-ladder.md`.
- **BQ** (default for AWC/AYWC when QLD State Titles is ticked): points, then
  head-to-head, fewest runs allowed between the tied teams, runs allowed vs the
  highest-ranked teams; points % first if any game was abandoned.
- All: a game ticked "No Result" (abandoned, no official result) is excluded.

## Queensland State Titles (`cfg.qldNorms`)

A form tickbox. BQ Technical Norms apply first, then Australian norms. For AWC:
14-player roster; players 17+ use the Open table (max 120, 106+ = 5 days); the
pitcher/catcher rule applies to under 18s only; `cfg.womensDiv` 1 or 2 (Division 2:
14+, 6 innings, 6-run limit in innings 1-3). For AYWC: 14-player roster. LL/IL/JL/SL
are unchanged. Full detail: `docs/qld-bq-technical-norms.md`.

Divisions: LL, IL, JL, SL (Little League rules, league age) and AYC U16, AYC U18,
AWC, AYWC (Australian / WBSC technical norms, actual age).

## Little League tournaments: ladder and tiebreakers (remember this)

Full rule text and our interpretations: `docs/little-league-pool-play-tiebreakers.md`.
Finals brackets: https://www.littleleague.org/downloads/double-elimination-tournament-brackets/

- Points: **Win 2, Draw 1, Loss 0**. Advancement is by best record in pool play;
  the tournament director sets how many teams advance before play starts.
- Tiebreak order (also used for finals seeding):
  1. **Head-to-head** among the tied teams. A team advances only if it beat every
     other tied team, in every pool game between them, and played each of them an
     equal number of times.
  2. **Runs-Allowed Ratio** = runs allowed in all pool games / defensive innings
     (6 per game for LL, 7 for IL/JL/SL, more for extra innings). Lowest advances.
     Once head-to-head fails, RA ratio decides all remaining places.
  3. Still level on RA ratio: head-to-head among those teams, else RA ratio from
     only the games between them. Advances ONE team, then revert to all-games RA.
  4. Still tied: Tournament Committee decides (playoff, blind draw or coin flip).
- Forfeits are usually recorded 6-0 (LL) or 7-0 (IL/JL/SL), only by Tournament
  Committee decree.

## Pitching rules (Australian divisions; tested in `apps-script/StatusRules.test.js`)

- BA 17.4/17.5 and BQ 35.9: a 3rd consecutive day of pitching is allowed, Short
  only ("Short only", ⚠️ Review if Start > 30); the 4th day is rest from pitching
  AND catching ("⛔ Rest, no catching"). LL divisions still black out the 3rd day.
- Maximum: DH/PH/PR only the next day (BA 17.2.1); BQ 35.10 also covers game 2
  the same day. QLD Women's: no catching
  the day after a Moderate or more (BQ 35.9), and that rest starts straight away: game 2
  the same day is "⛔ No pitch or catch" after a Moderate+ or a 3rd-consecutive-day Short
  in game 1 (ruling, Dec 2026). AYC tables go by age (15 and under 95, 16-17 105).
  Players with no DOB are treated as 18+. Any pitch is an assignment (Start or P).
- Same day (BA 17.6, 17.2.2, 18.1): pitched in game 1 = "⛔ No pitch or catch" in
  game 2; 46+ = "⛔ DH/PH/PR only"; caught in game 1 = "⛔ No pitching".
- ⚠️ Review when Start is past the daily limit (95 / 105 / 120 Open; BA 17.1.2, BQ 35.4),
  when P is past a Short with no Start, or Start > P. BQ 36.1 counts innings caught across
  the whole day. Pitches on a ⛔ day, or catching while STATUS says no catching / DH/PH/PR
  only, are ⚠️ Review (BA 17.11.1, BQ 35.14.1).
- Pitched and caught in the same game: ⚠️ Review when either order would be a breach (LL 4+
  innings or 41+; QLD under 18 4+ innings in the day; QLD 18+ Start 31+; BA 18.1 any). Clause-by-clause audit and rulings: `docs/pitching-rules-audit.md`.
- Any change to these rules needs a matching test in `StatusRules.test.js`.

## Conventions

- Apps Script code is ES5-style (`var`, `function`), no build step.
- User-facing text: use hyphens, not em dashes.
