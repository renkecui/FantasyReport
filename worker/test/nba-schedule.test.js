// The website's Schedule page data (web/js/state/nba-schedule.js), tested here with the Worker's tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NbaSchedule } from "../../web/js/state/nba-schedule.js";

const DATA = {
  nba_games: [
    { start: "2026-11-30T00:00Z", away: "BOS", home: "ORL" },  // 7 PM Sunday Nov 29 in New York
    { start: "2026-12-01T00:30Z", away: "POR", home: "BOS" },  // Monday Nov 30
    { start: "2026-12-03T03:00Z", away: "ORL", home: "POR", tbd: true },  // Wednesday Dec 2
  ],
  fantasy_weeks: [
    { number: 6, start: "2026-11-23", end: "2026-11-29" },
    { number: 7, start: "2026-11-30", end: "2026-12-06" },
  ],
};

test("games are grouped by their day in New York", () => {
  const s = new NbaSchedule(DATA);
  assert.deepEqual(s.gamesOn("2026-11-29").map(g => g.home), ["ORL"]);
  assert.deepEqual(s.gamesOn("2026-11-30").map(g => g.home), ["BOS"]);
  assert.deepEqual(s.teams, ["BOS", "ORL", "POR"]);
});

test("a week's days run Monday to Sunday", () => {
  const s = new NbaSchedule(DATA);
  assert.deepEqual(s.days(s.weeks[1]), ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03",
    "2026-12-04", "2026-12-05", "2026-12-06"]);
});

test("a team's game on a day, home or away", () => {
  const s = new NbaSchedule(DATA);
  assert.deepEqual({ ...s.teamOn("POR", "2026-11-30"), game: undefined }, { opp: "BOS", home: false, game: undefined });
  assert.equal(s.teamOn("ORL", "2026-11-30"), undefined);
});

test("games per week, and games left from a day on", () => {
  const s = new NbaSchedule(DATA);
  assert.equal(s.count("BOS", s.weeks[0]), 1);
  assert.equal(s.count("POR", s.weeks[1]), 2);
  assert.equal(s.count("POR", s.weeks[1], "2026-12-01"), 1);
});

test("the current week holds today; before the season the first, after it the last", () => {
  const s = new NbaSchedule(DATA);
  assert.equal(s.currentWeekIndex("2026-11-30"), 1);
  assert.equal(s.currentWeekIndex("2026-11-29"), 0);
  assert.equal(s.currentWeekIndex("2026-10-01"), 0);
  assert.equal(s.currentWeekIndex("2027-05-01"), 1);
});

test("older league.json files without a schedule", () => {
  assert.equal(new NbaSchedule({}).available, false);
  assert.equal(new NbaSchedule(DATA).available, true);
});

test("logos use ESPN's file names", () => {
  assert.equal(NbaSchedule.logo("WAS"), "https://a.espncdn.com/i/teamlogos/nba/500/wsh.png");
  assert.equal(NbaSchedule.logo("BOS"), "https://a.espncdn.com/i/teamlogos/nba/500/bos.png");
});
