// The Teams page's "Starter games" tile (web/js/state/starter-games.js), tested with the Worker's tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import { StarterGames } from "../../web/js/state/starter-games.js";

// Week 7 runs Monday Nov 30 to Sunday Dec 6; today is Thursday Dec 3.
const league = {
  liveWeek: { number: 7 },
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
    { slot: "PG", nba_team: "BOS", weeks: { 7: { games: 2 } } },  // played both: Mon, Wed
    { slot: "C", nba_team: "POR", weeks: {} },                     // sat out Monday's game
    { slot: "Bench", nba_team: "ORL", weeks: { 7: { games: 1 } } },
    { slot: "IR", nba_team: "BOS", weeks: {} },
  ],
};

test("games the starters played, plus their games from today on; sat-out games don't count", () => {
  const c = new StarterGames(league, "2026-12-03").count("Flightcrew");
  // played: 2 (BOS) + 0 (POR sat out Monday); left: BOS Sun, POR Thu and Sun
  assert.deepEqual(c, { played: 2, left: 3, total: 5 });
});

test("nothing to show without a schedule", () => {
  assert.equal(new StarterGames({ ...league, data: {} }, "2026-12-03").count("Flightcrew"), null);
});

test("adding a starter who plays more games raises the count; benching one lowers it", () => {
  const roster = league.roster();
  const before = new StarterGames(league, "2026-12-03").count("Flightcrew");
  // A new pickup on POR (Thu and Sun still to play) takes the bench player's spot in the lineup.
  const added = { ...league, roster: () => [...roster.slice(0, 2), { slot: "UTIL", nba_team: "POR", weeks: {} }, ...roster.slice(2)] };
  assert.deepEqual(new StarterGames(added, "2026-12-03").count("Flightcrew"), { played: 2, left: 5, total: 7 });
  assert.equal(before.total, 5);
  // Moving the BOS starter to the bench drops his 2 played games and his Sunday game.
  const benched = { ...league, roster: () => [{ ...roster[0], slot: "Bench" }, ...roster.slice(1)] };
  assert.deepEqual(new StarterGames(benched, "2026-12-03").count("Flightcrew"), { played: 0, left: 2, total: 2 });
});
