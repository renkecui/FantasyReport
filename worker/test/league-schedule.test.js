import assert from "node:assert/strict";
import { test } from "node:test";
import { League } from "../../web/js/state/league.js";

const leagueWith = data => Object.assign(Object.create(League.prototype), { data });
const DATA = {
  nba_games: [{ start: "2026-12-04T03:00Z", away: "BOS", home: "LAL" }],
  fantasy_weeks: [{ number: 7, start: "2026-11-30", end: "2026-12-06" }],
};

test("the league's schedule finds a team's game on a New York day", () => {
  const { schedule } = leagueWith(DATA);
  assert.equal(schedule.teamOn("BOS", "2026-12-03").opp, "LAL");
  assert.equal(schedule.teamOn("BOS", "2026-12-04"), undefined);
});

test("a schedule ESPN didn't send is unavailable, not a day without games", () => {
  assert.equal(leagueWith({ nba_games: [], fantasy_weeks: [] }).schedule.available, false);
});

test("the schedule is built once, and again when new data arrives", () => {
  const league = leagueWith(DATA);
  assert.equal(league.schedule, league.schedule);
  const before = league.schedule;
  league.data = { ...DATA };
  assert.notEqual(league.schedule, before);
});
