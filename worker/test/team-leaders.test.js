import assert from "node:assert/strict";
import { test } from "node:test";
import { TeamLeaders } from "../../web/js/state/team-leaders.js";

const player = (id, name, games, totals) => ({ id, name, games, totals });
const weeks = [
  { number: 1, players: [
    player(1, "Alpha", 2, { FGM: 5, FGA: 10, FTM: 2, FTA: 4, "3PM": 3, REB: 10, AST: 8, STL: 2, BLK: 1, TO: 4, PTS: 25 }),
    player(2, "Bravo", 2, { FGM: 4, FGA: 5, FTM: 5, FTA: 6, "3PM": 4, REB: 12, AST: 5, STL: 3, BLK: 0, TO: 2, PTS: 25 }),
    player(4, "No games", 0, {}),
  ] },
  { number: 2, players: [
    player(1, "Alpha", 1, { FGM: 4, FGA: 5, FTM: 3, FTA: 3, "3PM": 2, REB: 5, AST: 4, STL: 1, BLK: 2, TO: 1, PTS: 10 }),
    player(3, "Added last week", 1, { FGM: 2, FGA: 3, FTM: 1, FTA: 2, "3PM": 1, REB: 4, AST: 2, STL: 0, BLK: 0, TO: 3, PTS: 8 }),
  ] },
];

test("season leaders sum a player's credited weeks and show counting stats only", () => {
  const leaders = new TeamLeaders(weeks).season();
  const byCategory = Object.fromEntries(leaders.map(result => [result.category, result]));
  assert.deepEqual(leaders.map(result => result.category), ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO"]);
  assert.deepEqual(byCategory.PTS, { category: "PTS", names: ["Alpha"], value: 35 });
  assert.deepEqual(byCategory.TO, { category: "TO", names: ["Alpha"], value: 5 });
  assert.equal(byCategory["FG%"], undefined);
});

test("weekly leaders use that week's members, include ties, and exclude players without a game", () => {
  const leaders = new TeamLeaders(weeks);
  assert.deepEqual(leaders.week(1).map(result => result.category), ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO"]);
  const weekOne = Object.fromEntries(leaders.week(1).map(result => [result.category, result]));
  const weekTwo = Object.fromEntries(leaders.week(2).map(result => [result.category, result]));
  assert.deepEqual(weekOne.PTS, { category: "PTS", names: ["Alpha", "Bravo"], value: 25 });
  assert.deepEqual(weekTwo.PTS, { category: "PTS", names: ["Alpha"], value: 10 });
  assert.deepEqual(weekOne.TO, { category: "TO", names: ["Alpha"], value: 4 });
  assert.deepEqual(weekTwo.TO, { category: "TO", names: ["Added last week"], value: 3 });
  assert.equal(weekTwo["FG%"], undefined);
  assert.equal(weekTwo["FT%"], undefined);
  assert.ok(!weekOne.PTS.names.includes("Added last week"));
});

test("whole-league leaders combine every team's players and a midweek team change", () => {
  const leagueWeeks = [{ number: 3, players: {
    A: [player(10, "Moved player", 1, { PTS: 18, REB: 4, AST: 3, STL: 1, BLK: 0, "3PM": 2, TO: 3 })],
    B: [
      player(10, "Moved player", 1, { PTS: 14, REB: 5, AST: 2, STL: 0, BLK: 1, "3PM": 1, TO: 4 }),
      player(11, "One team player", 2, { PTS: 30, REB: 12, AST: 8, STL: 2, BLK: 2, "3PM": 5, TO: 5 }),
    ],
  } }];
  const leaders = TeamLeaders.forLeague(leagueWeeks);
  const weekly = Object.fromEntries(leaders.week(3).map(result => [result.category, result]));
  const season = Object.fromEntries(leaders.season().map(result => [result.category, result]));

  assert.deepEqual(weekly.PTS, { category: "PTS", names: ["Moved player"], value: 32 });
  assert.deepEqual(season.PTS, weekly.PTS);
  assert.deepEqual(weekly.REB, { category: "REB", names: ["One team player"], value: 12 });
  assert.deepEqual(weekly.TO, { category: "TO", names: ["Moved player"], value: 7 });
});
