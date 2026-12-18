# Pitching rules audit (BA 17-18, BQ Women's 35-36)

Sources, quoted exactly:
- **BA**: Australian Championships Technical Norms V4.1 (September 2025), sections 17-18.
- **BQ**: BQ Tournament Technical Norms Women's (November 2025, v12), sections 35-36.

Which rules a player gets (`catchMode` in `apps-script/Code.gs`):

| Player | Rules |
|---|---|
| AYC U16, AYC U18, AYWC, AWC under 18 (not QLD) | BA 17 and 18.1 ("strict") |
| AWC 18+ (not QLD) | No limits (BA 17.2 has no 18+ AWC row; 18.1 exception) |
| QLD AWC under 18 | BQ 35 + BQ 36, BA where BQ is silent ("bq36") |
| QLD AWC 18+, and anyone with no DOB | BQ 35 Open table, no BQ 36 ("adultbq") |

Every test named below is in `apps-script/StatusRules.test.js`.

## BA 17 - Pitching

| Clause | Wording | Tracker | Test |
|---|---|---|---|
| 17.1.2 | "A pitcher reaching his/her daily limit of pitches for a Maximum assignment is to be removed from the game once he/she has completed the batter" | **Fixed in this audit.** ⚠️ Review when Start (first pitch to last batter) is past the daily limit. P may go past it while finishing that batter. | "Start at the daily limit ... past it is flagged" |
| 17.1.4 | "Should any pitcher play out of their age group, the pitch limits and rest requirements relevant to that pitchers age must be adhered to" | AWC, AYC U16 and AYC U18: 15 and under use the 95 table, 16-17 the 105 table (ruling 3). | "Non-QLD Women's 16-17: U18 table" |
| 17.1.5, 17.1.6 | Balks count; a "no pitch" does not | Scorer's count. Nothing to calculate. | - |
| 17.2 | U16 AYC / AYWC: max 95, 1-30 / 31-45 / 46-60 / 61-75 / 76+. U18 AYC / AWC (if U18): max 105, 1-30 / 31-45 / 46-60 / 61-80 / 81+. 0-4 days rest. | Tables match. Rest counted in calendar days from Start. | "AYC U18: Major", "Maximum (81+)", "AYC U16: Maximum is 76+" |
| 17.2.1 | "Any player pitching a Maximum assignment will be required to complete one day's rest before any playing participation except as a designated hitter or for pinch hitting and pinch running" | Next day "⛔ Rest, DH/PH/PR only", C black. Game 2 the same day is covered by 17.2.2. | "AYC U18: Maximum (81+) = 4 days rest, next day DH/PH/PR only" |
| 17.2.2 | "If a player pitches a substantial, or more, in the first game of a double header, then they can only participate in the second game ... as a designated hitter, pinch hitter or runner." | Start 46+ in game 1: game 2 "⛔ DH/PH/PR only", C black (U16, U18, AYWC, AWC under 18, QLD under 18). | "Substantial in game 1 = DH/PH/PR only in game 2" (U18, QLD junior) |
| 17.3 | "No rest days are required after a short pitching assignment." | Short = "Nil". | "QLD Women's adult: Short = no rest" |
| 17.4 | "For three (3) Short assignments on successive days, (1) One days' rest is required from pitching and catching." | Day 4 "⛔ Rest, no catching", C black. | "after three consecutive days, day 4 is rest from pitching AND catching" (every division) |
| 17.5 | "The 3rd consecutive assignment on successive days may only be a Short Assignment." | Day 3 "Short only"; ⚠️ Review if Start > 30. | "a 3rd consecutive day ... Short only", "more than a Short on the 3rd consecutive day is flagged" |
| 17.6 | "players are ineligible to pitch more than one outing per day, including shorts" | Pitched in game 1: game 2 "⛔ No pitch or catch" (BA, because of 18.1). | "pitched in game 1 = no pitching or catching in game 2" |
| 17.7 | "the delivery of even one pitch shall be considered one assignment" | Start or P above 0 counts as pitched. **Fixed in this audit:** P past a Short with no Start, or Start bigger than P, is ⚠️ Review, because rest is worked out from Start and would otherwise show Nil. | "an assignment counts even with only P entered", "P past a Short with no Start is flagged", "Start bigger than P is flagged" |
| 17.8 | "A player once removed from pitching may not pitch again in the same game." | Not trackable from the counts (umpire / scorer). | - |
| 17.11.1 | "Using a pitcher who has not had the required rest in either a pitching or defensive capacity is considered a serious breach" | **Fixed in this audit:** pitches entered on a ⛔ day, or innings caught while STATUS says no catching or DH/PH/PR only, show ⚠️ Review. Before, the cell only turned black. Catching on a plain "⛔ Rest" day is allowed (pitching rest only). | "Pitched on a rest day is flagged", "Pitched in both games of a day is flagged", "DH/PH/PR only: catching is flagged", "catching on a ⛔ Rest day ... is fine" |
| 17.9, 17.10 | Scorebook entries, ineligible list to the Chief Umpire | Process. The STATUS column is that list. | - |

## BA 18 - Pitcher/catcher

| Clause | Wording | Tracker | Test |
|---|---|---|---|
| 18.1 | "No player may pitch and catch on the same day. Exception- Any player 18 or over at AWC." | Caught in game 1: game 2 "⛔ No pitching". Pitched in game 1: game 2 "⛔ No pitch or catch". Both in one game: ⚠️ Review. Not applied to AWC 18+. | "caught in game 1 = no pitching in game 2", "pitching and catching in the same game is flagged" |

## BQ Women's 35 - Pitching (QLD State Titles, AWC)

| Clause | Wording | Tracker | Test |
|---|---|---|---|
| 35.1 | Open: 120, 1-30 / 31-45 / 46-60 / 61-80 / 81+. 13-16: 95, 1-30 / 31-45 / 46-60 / 61-75 / 76+. Rest carries into the next BQ tournament. | Players 17+ on the Open table, 13-16 on the 95 table. Carry-over is in the instructions only. | "QLD Women's junior: 13-16 table, Major 61-75" |
| 35.2 | "The pitcher will only be required to observe the calendars day(s) rest of the threshold he/she reached during that at-bat" | Rest is from Start, the pitch number of the first pitch to the last batter (the usual scorer convention). | (all rest tests) |
| 35.4 | "A pitcher reaching their daily limit of pitches for a Maximum Assignment is to be removed from the game ... upon completion of the batter" | **Fixed in this audit:** as BA 17.1.2 (120 Open, 95 for 13-16). | "Start at the daily limit ... past it is flagged" |
| 35.6 | "Pitch limits and rest requirements are specific to that pitcher's age" | Per player, from DOB. | - |
| 35.9 Maximum | "One (1) day rest from any defensive role. An additional three (3), bringing the total to four (4) days rest from pitching. 106 + pitches in an outing requires five (5) days rest from pitching" | 4 days (5 days for Start 106+). Next day "⛔ Rest, DH/PH/PR only", C black. | "QLD Women's adult: Maximum = DH/PH/PR only next day; 106+ = 5 days" |
| 35.9 Major | "One (1) day rest from catching. Three (3) days rest from pitching" | 3 days. Next day "⛔ Rest, no catching", C black. | "QLD Women's adult: Major = 3 days pitching, 1 day catching" |
| 35.9 Substantial | "One (1) day rest from catching. Two (2) days rest from pitching" | 2 days. Next day no catching. | (same mechanism as Major and Moderate) |
| 35.9 Moderate | "One (1) day rest from catching. One (1) day rest from pitching" | 1 day. Next day "⛔ Rest, no catching". | "QLD Women's adult: Moderate = 1 day rest from pitching and catching" |
| 35.9 Short | "for three (3) short assignments on consecutive days, one (1) day's rest is required from pitching and catching. The third assignment on consecutive days must be a short assignment." | As BA 17.4 / 17.5. | (three-day tests, QLD adult and junior) |
| 35.10 | "Any Player pitching a Maximum Assignment will be required to complete one (1) day's rest before any playing participation except as a Designated Hitter or for pinch hitting and pinch running." | Rest starts straight away: game 2 the same day "⛔ DH/PH/PR only", next day "⛔ Rest, DH/PH/PR only". | "QLD Women's adult: Maximum in game 1 = DH/PH/PR only in game 2 and the next day" |
| 35.14.1 | Same wording as BA 17.11.1 | **Fixed in this audit:** as BA 17.11.1. | "caught the day after a Moderate is flagged (BQ 35.9, live case)" |
| 35.11 | Any pitch is an assignment | As BA 17.7. | as above |
| 35.12 | "A Player once removed as a pitcher may not pitch again in the same day." | Pitched in game 1: game 2 "⛔ No pitching". | "QLD Women's adult: pitched in game 1 = no pitching in game 2, may catch" |

## BQ Women's 36 - Pitcher/catcher (under 18 only)

| Clause | Wording | Tracker | Test |
|---|---|---|---|
| 36.1 | "Any Player who has played the position of catcher in four (4) or more innings, is not eligible to pitch on that calendar day ... catches a single pitch in their fourth innings as catcher in a day" | **Fixed in this audit:** innings caught in games 1 and 2 now add up (2 + 2 = no pitching). Before, each game was counted on its own. Caught first, then pitched, follows entry order. | "2 innings caught in game 1 + 2 in game 2 = no pitching", "2 + 1 innings caught = may still pitch", "pitched game 2 first, then caught" |
| 36.2 | "A pitcher who exceeds a Short Assignment in a game cannot play the position of catcher for the remainder of that day." | C black for the rest of the day once Start is 31+; catching after that is ⚠️ Review. | "QLD Women's junior: more than a Short = no catching rest of day" |

## Found in the live trackers while auditing

- **Jo Weiss, North QLD Storm (Div 2):** Start 42 (Moderate) in Friday game 2, then 3 innings
  caught in Saturday game 2, when 35.9 requires one day's rest from catching. Before this
  audit the C cell was only blacked out; it now shows ⚠️ Review.
- **Maree Ferguson, Brisbane West Wolves (Div 2):** Start 36 (Moderate) in Friday game 1, then
  3 innings caught in Friday game 2. This is the case in question 1 below.

## Rulings (December 2026)

1. **QLD, Moderate or more in game 1: no catching in game 2 the same day.** The 35.9 rest from
   catching starts straight away. Game 2 shows "⛔ No pitch or catch", C black, catching is ⚠️ Review.
   (Maree Ferguson's Friday catch, Div 2, now shows ⚠️ Review.)
2. **QLD, Short on the 3rd consecutive day in game 1: no catching in game 2.** The 35.9 rest
   from pitching and catching starts straight away, then the 4th day is rest as before.
3. **AYC U16 / U18: the pitching table goes by the player's age** (BA 17.1.4): 15 and under use
   the 95 table, 16-17 the 105 table, whatever the division.
4. **Missing dates of birth stay "treated as 18+".**

Still not covered: the BQ Youth norms (AYWC, QLD) pitching section was not available for this
audit, so AYWC follows BA.

Little League divisions (LL, IL, JL, SL) are outside this audit, apart from the
same-game check below.

## Pitched and caught in the same game (December 2026)

The sheet has one Start/P and one C per game, so it cannot tell which came first. STATUS shows
⚠️ Review whenever at least one order would be a breach, so the scorer checks the scorebook:

| Mode | Flagged when, in one game | Rule |
|---|---|---|
| LL / IL / JL / SL | pitched and caught 4+ innings, or Start 41+ and caught | BQ Youth 42.1.2, 42.1.5 (LLI TR 4) |
| LL / IL / JL / SL, game 2 | caught after Start 41+ in game 1, or after catching then Start 21+ (31+ at 15-16) in game 1 | 42.1.5, 42.1.3 |
| QLD Women's under 18 | pitched and caught, with 4+ innings caught across the day | BQ 36.1 (Start 31+ with catching was already flagged, 36.2) |
| QLD Women's 18+ | Start 31+ and caught | BQ 35.9 / 35.10, ruling 1 above |
| AYC, AYWC, non-QLD AWC under 18 | pitched and caught (unchanged) | BA 18.1 |
| Non-QLD AWC 18+ | never | BA 18.1 exception |

Under 4 innings and under 41 pitches in one LL game is not flagged: it is a breach only if the
player went back to catcher after 21+ pitches, which the counts cannot show. Found in the LL
Girls export: Lara Masuda (BNE NTH LL, Wednesday game 2, Start 62 and 5.1 innings caught) now
shows ⚠️ Review; Millie Ham (Start 37, 2 innings) does not.
