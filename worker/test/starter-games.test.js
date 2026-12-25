// The Teams page's "Starter games" tile (web/js/state/starter-games.js), tested with the Worker's tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { StarterGames } from "../../web/js/state/starter-games.js";

// Week 7 runs Monday Nov 30 to Sunday Dec 6; today is Thursday Dec 3.
// Lineup slots are the most any team has filled now: PG and C here. The bench player (SF) fits
// neither, so the games left are the starters' own unless a test says otherwise.
const league = {
  liveWeek: { number: 7 },
  teamNames: ["Flightcrew"],
  data: {
    nba_games: [
      { start: "2026-12-01T00:30Z", away: "POR", home: "BOS" },  // Mon: BOS and POR
      { start: "2026-12-03T00:30Z", away: "BOS", home: "ORL" },  // Wed: BOS and ORL
      { start: "2026-12-04T00:30Z", away: "ORL", home: "POR" },  // Thu (today): ORL and POR
      { start: "2026-12-06T20:00Z", away: "BOS", home: "POR" },  // Sun: BOS and POR
    ],
    fantasy_weeks: [{ number: 7, start: "2026-11-30", end: "2026-12-06" }],
  },
  roster: () => [
    { slot: "PG", name: "BOS guard", nba_team: "BOS", positions: "PG", weeks: { 7: { games: 2 } } },  // played both: Mon, Wed
    { slot: "C", name: "POR center", nba_team: "POR", positions: "C", weeks: {} },                     // sat out Monday's game
    { slot: "Bench", name: "ORL forward", nba_team: "ORL", positions: "SF", weeks: { 7: { games: 1 } } },
    { slot: "IR", name: "BOS injured", nba_team: "BOS", positions: "PG", weeks: {} },
  ],
};

test("older files: games the current starters played, plus their games from today on", () => {
  const c = new StarterGames(league, "2026-12-03").count("Flightcrew");
  // played: 2 (BOS) + 0 (POR sat out Monday); left: BOS Sun, POR Thu and Sun
  assert.deepEqual(c, { played: 2, left: 3, total: 5, byDay: false });
});

// The update counts each finished day's starters (dropped players included, benched games left out).
const byDay = (days, week = 7) => ({ ...league, data: { ...league.data, starter_games: { week, days } } });

test("played comes from each finished day's lineup, including players dropped since", () => {
  // Mon: 3 games in starting slots (one by a player dropped Tuesday); Tue: 0; Wed: 2.
  const c = new StarterGames(byDay({ "2026-11-30": { Flightcrew: 3 }, "2026-12-01": { Flightcrew: 0 },
                                     "2026-12-02": { Flightcrew: 2 } }), "2026-12-03").count("Flightcrew");
  // left: the current starters' games from today (BOS Sun, POR Thu and Sun)
  assert.deepEqual(c, { played: 5, left: 3, total: 8, byDay: true });
});

test("games left follow the starting lineups saved on ESPN for each exact day", () => {
  const exact = byDay({
    "2026-11-30": { Flightcrew: 3 }, "2026-12-01": { Flightcrew: 0 }, "2026-12-02": { Flightcrew: 2 },
  });
  exact.data.starter_games.scheduled = {
    "2026-12-03": { Flightcrew: 1 },  // the saved lineup has one of today's two playing roster members starting
    "2026-12-06": { Flightcrew: 1 },  // and one of Sunday's two
  };
  const c = new StarterGames(exact, "2026-12-03").count("Flightcrew");
  assert.deepEqual(c, { played: 5, left: 2, total: 7, byDay: true });
});

test("Flightcrew has 19 starter games used out of 37 saved for the week", () => {
  const planned = byDay({
    "2026-11-30": { Flightcrew: 7 }, "2026-12-01": { Flightcrew: 3 }, "2026-12-02": { Flightcrew: 8 },
  });
  planned.data.starter_games.scheduled = Object.fromEntries([
    ["2026-11-30", 8], ["2026-12-01", 3], ["2026-12-02", 8], ["2026-12-03", 0],
    ["2026-12-04", 6], ["2026-12-05", 6], ["2026-12-06", 6],
  ].map(([day, games]) => [day, { Flightcrew: games }]));
  const c = new StarterGames(planned, "2026-12-03").count("Flightcrew");
  // Monday's eighth scheduled starter was OUT/DNP and still counts.
  assert.deepEqual(c, { played: 19, left: 18, total: 37, byDay: true });
});

test("a team missing from a day played no games in a starting slot that day", () => {
  const c = new StarterGames(byDay({ "2026-11-30": { Other: 4 } }), "2026-12-01").count("Flightcrew");
  assert.equal(c.played, 0);
});

test("just after midnight, a day ESPN hasn't counted yet stays with the games left", () => {
  // Today is Thursday, but the update only counted through Tuesday: Wednesday's BOS game is still "left".
  const c = new StarterGames(byDay({ "2026-11-30": { Flightcrew: 1 }, "2026-12-01": { Flightcrew: 0 } }), "2026-12-03")
    .count("Flightcrew");
  assert.deepEqual(c, { played: 1, left: 4, total: 5, byDay: true });
});

test("counts for another week are ignored (older file style is used)", () => {
  assert.equal(new StarterGames(byDay({ "2026-11-23": { Flightcrew: 9 } }, 6), "2026-12-03").count("Flightcrew").byDay, false);
});

test("nothing to show without a schedule", () => {
  assert.equal(new StarterGames({ ...league, data: {} }, "2026-12-03").count("Flightcrew"), null);
});

test("adding a starter who plays more games raises the count; benching one lowers it", () => {
  const roster = league.roster();
  const before = new StarterGames(league, "2026-12-03").count("Flightcrew");
  // A new pickup on POR (Thu and Sun still to play) goes into a UTIL slot.
  const added = { ...league, roster: () => [...roster.slice(0, 2), { slot: "UTIL", nba_team: "POR", positions: "SF", weeks: {} }, ...roster.slice(2)] };
  assert.deepEqual(new StarterGames(added, "2026-12-03").count("Flightcrew"), { played: 2, left: 5, total: 7, byDay: false });
  assert.equal(before.total, 5);
  // Moving the BOS starter to the bench drops his 2 played games and his Sunday game.
  const benched = { ...league, roster: () => [{ ...roster[0], slot: "Bench" }, ...roster.slice(1)] };
  assert.deepEqual(new StarterGames(benched, "2026-12-03").count("Flightcrew"), { played: 0, left: 2, total: 2, byDay: false });
});

test("a bench player who fits an open slot on a day still to come counts toward the games left", () => {
  // The bench player (ORL) can play PG: on Thursday the BOS point guard has no game, so he can start.
  const roster = league.roster();
  const guard = { ...league, roster: () => [...roster.slice(0, 2), { ...roster[2], positions: "PG, SG" }, roster[3]] };
  // left: Thu POR (C) + ORL (PG); Sun BOS (PG) + POR (C)
  assert.deepEqual(new StarterGames(guard, "2026-12-03").count("Flightcrew"), { played: 2, left: 4, total: 6, byDay: false });
});

test("players on IR don't count toward the games left", () => {
  const roster = league.roster();
  // The BOS starter moved to IR: neither his Sunday game nor the other IR player's counts.
  const hurt = { ...league, roster: () => [roster[1], roster[2], { ...roster[0], slot: "IR" }, roster[3]] };
  assert.equal(new StarterGames(hurt, "2026-12-03").count("Flightcrew").left, 2);  // POR Thu and Sun only
});

// Today, as games are played: each update says which of today's starters have played (slot and name).
// Mon-Wed are counted (3 + 0 + 2 = 5); Thursday's ORL-POR game starts at 7:30 PM in New York (00:30 UTC).
const MON_TO_WED = { "2026-11-30": { Flightcrew: 3 }, "2026-12-01": { Flightcrew: 0 }, "2026-12-02": { Flightcrew: 2 } };
const withToday = (played, { days = MON_TO_WED, day = "2026-12-03", games = league.data.nba_games, roster = league.roster } = {}) => ({
  ...league, roster,
  data: { ...league.data, nba_games: games, starter_games: { week: 7, days, today: { day, played: { Flightcrew: played } } } },
});
const THU_3PM = new Date("2026-12-03T20:00:00Z"), THU_9PM = new Date("2026-12-04T02:00:00Z"), THU_1030PM = new Date("2026-12-04T03:30:00Z");
const CENTER = { slot: "C", name: "POR center" };

test("before tonight's games, today's games are all still left", () => {
  const c = new StarterGames(withToday([]), "2026-12-03", THU_3PM).count("Flightcrew");
  assert.deepEqual(c, { played: 5, left: 3, total: 8, byDay: true });  // left: POR Thu, BOS and POR Sun
});

test("once a starter's game is played it moves from left to played", () => {
  // The POR center played tonight: played goes up by 1, Thursday has no game left.
  const c = new StarterGames(withToday([CENTER]), "2026-12-03", THU_1030PM).count("Flightcrew");
  assert.deepEqual(c, { played: 6, left: 2, total: 8, byDay: true });
  // Also while his game is still under way: it isn't counted again as left.
  assert.deepEqual(new StarterGames(withToday([CENTER]), "2026-12-03", THU_9PM).count("Flightcrew"),
    { played: 6, left: 2, total: 8, byDay: true });
});

test("an OUT/DNP starter counts as used when his NBA game begins", () => {
  const active = withToday([]);
  active.data.starter_games.today.starters = { Flightcrew: [
    { slot: "C", name: "POR center", nba_team: "POR" },
    { slot: "UTIL", name: "ORL out", nba_team: "ORL" },
  ] };
  active.data.starter_games.scheduled = { "2026-12-03": { Flightcrew: 2 } };
  // Before the 7:30 PM ORL-POR game, both games are left. Once it begins, both move to used even
  // though the ORL player records no stats. Sunday's BOS and POR games remain.
  assert.deepEqual(new StarterGames(active, "2026-12-03", THU_3PM).count("Flightcrew"),
    { played: 5, left: 4, total: 9, byDay: true });
  assert.deepEqual(new StarterGames(active, "2026-12-03", THU_9PM).count("Flightcrew"),
    { played: 7, left: 2, total: 9, byDay: true });
});

test("a game under way whose starter hasn't played yet is still left", () => {
  // At 9 PM the POR game is on, but the center hasn't checked in (or the next update hasn't seen it yet).
  const c = new StarterGames(withToday([]), "2026-12-03", THU_9PM).count("Flightcrew");
  assert.deepEqual(c, { played: 5, left: 3, total: 8, byDay: true });
});

test("older data without saved starter details leaves a DNP out after the game ends", () => {
  // 3 hours after the 7:30 PM start the game is taken as over.
  const c = new StarterGames(withToday([]), "2026-12-03", THU_1030PM).count("Flightcrew");
  assert.deepEqual(c, { played: 5, left: 2, total: 7, byDay: true });
});

test("a later game tonight is still left, in a slot no one has played in yet", () => {
  // BOS also plays at 10 PM: at 9 PM the POR center has played (C used), the BOS guard is still to play (PG open).
  const games = [...league.data.nba_games, { start: "2026-12-04T03:00Z", away: "BOS", home: "LAL" }];
  const c = new StarterGames(withToday([CENTER], { games }), "2026-12-03", THU_9PM).count("Flightcrew");
  assert.deepEqual(c, { played: 6, left: 3, total: 9, byDay: true });  // left: BOS Thu, BOS and POR Sun
  // If the PG slot was already used today (by a guard dropped since), the BOS guard can't start in it.
  const full = new StarterGames(withToday([CENTER, { slot: "PG", name: "" }], { games }), "2026-12-03", THU_9PM).count("Flightcrew");
  assert.deepEqual(full, { played: 7, left: 2, total: 9, byDay: true });
});

test("just after midnight, the day ESPN hasn't closed yet counts its games played so far", () => {
  const c = new StarterGames(withToday([CENTER]), "2026-12-04", new Date("2026-12-04T05:10:00Z")).count("Flightcrew");
  assert.deepEqual(c, { played: 6, left: 2, total: 8, byDay: true });
});

test("a day already counted isn't counted again", () => {
  const days = { ...MON_TO_WED, "2026-12-03": { Flightcrew: 1 } };
  const c = new StarterGames(withToday([CENTER], { days }), "2026-12-04", new Date("2026-12-04T15:00:00Z")).count("Flightcrew");
  assert.deepEqual(c, { played: 6, left: 2, total: 8, byDay: true });
});
