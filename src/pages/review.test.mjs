// Review step tests. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { getDayLabels, buildTeamsPayload, reviewWarnings } from "./review.mjs";

const days = (games, labels = ["Friday", "Saturday", "Sunday"]) => labels.map((label, i) => ({ label, games: games[i] }));
const team = (name, players, schedule) => ({ name, players, schedule: schedule && schedule.map((games, dayIdx) => ({ dayIdx, games })) });
const pl = (surname, firstName = "A", number = "", dob = "2000-01-01") => ({ surname, firstName, number, dob });
const form = (over) => ({ teams: [team("Sharks", [pl("Lee")]), team("Bears", [pl("Kim")])], days: days([1, 2, 1]),
  sameSchedule: true, startDate: "2026-12-11", division: "AWC", finalsTeams: 2, ...over });

test("day names follow the start date (11 Dec 2026 is a Friday)", () => {
  assert.deepEqual(getDayLabels("2026-12-11", 3), ["Friday", "Saturday", "Sunday"]);
});

test("a clean setup has no warnings", () => {
  assert.deepEqual(reviewWarnings(form()), []);
});

test("same schedule: every team gets the day settings; empty player rows are dropped", () => {
  const p = buildTeamsPayload([team("", [pl("Lee"), { surname: " ", firstName: "", number: "4", dob: "" }])], days([1, 2, 1]), true);
  assert.equal(p[0].name, "Team 1");
  assert.deepEqual(p[0].days.map((d) => d.games), [1, 2, 1]);
  assert.equal(p[0].players.length, 1);
  assert.equal(p[0].players[0].surname, "Lee");
});

test("separate schedules: the odd team out and an odd number of team-games are flagged", () => {
  const w = reviewWarnings(form({ sameSchedule: false, teams: [
    team("Sharks", [pl("Lee")], [1, 2, 1]), team("Bears", [pl("Kim")], [1, 2, 1]), team("Owls", [pl("Ng")], [1, 1, 1]), team("Rays", [pl("Oh")], [1, 2, 1])] }));
  assert.ok(w.some((x) => /^Saturday: 7 team-games/.test(x)), w.join("\n"));
  assert.ok(w.some((x) => x.startsWith("Owls has a different schedule from most teams (Saturday 1 game)")), w.join("\n"));
  assert.equal(w.filter((x) => /different schedule/.test(x)).length, 1);
});

test("roster problems: no players, empty rows, no DOB, repeated number, impossible age", () => {
  const w = reviewWarnings(form({ teams: [
    team("Sharks", [pl("Lee", "A", "7"), pl("Ray", "B", "7", ""), { surname: "", firstName: "", number: "", dob: "" }, pl("Old", "C", "", "1900-01-01")]),
    team("Bears", [{ surname: "", firstName: "", number: "", dob: "" }])] }));
  assert.ok(w.includes("Bears has no players."));
  assert.ok(w.includes("Sharks: 1 empty player row will be left out."));
  assert.ok(w.some((x) => x.startsWith("Sharks: 1 player has no date of birth - treated as 18 or over")));
  assert.ok(w.some((x) => x.startsWith("Sharks: number 7 is used twice")));
  assert.ok(w.some((x) => x.includes("makes them 126")));
});

test("names, day labels and finals", () => {
  const w = reviewWarnings(form({ teams: [team("Sharks", [pl("Lee")]), team("sharks", [pl("Kim")])],
    days: days([1, 1, 1], ["Friday", "Sunday", "Sunday"]), finalsTeams: 3 }));
  assert.ok(w.some((x) => x.startsWith('Two teams are called "sharks"')));
  assert.ok(w.includes("Day 2 is labelled Sunday, but counting from the start date it is Saturday."));
  assert.ok(w.includes("3 teams advance to finals, but there are only 2 teams."));
});
