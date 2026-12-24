import assert from "node:assert/strict";
import { test } from "node:test";
import { TeamLeaders } from "../../web/js/state/team-leaders.js";

const CATEGORIES = ["FG%", "FT%", "3PM", "REB", "AST", "STL", "BLK", "TO", "PTS"];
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
  const leaders = new TeamLeaders(weeks, CATEGORIES, ["TO"]).season();
  const byCategory = Object.fromEntries(leaders.map(result => [result.category, result]));
  assert.deepEqual(leaders.map(result => result.category), ["3PM", "REB", "AST", "STL", "BLK", "PTS"]);
  assert.deepEqual(byCategory.PTS, { category: "PTS", names: ["Alpha"], value: 35 });
  assert.equal(byCategory["FG%"], undefined);
  assert.equal(byCategory.TO, undefined);
});

test("weekly leaders use that week's members, include ties, and exclude players without a game", () => {
  const leaders = new TeamLeaders(weeks, CATEGORIES, ["TO"]);
  const weekOne = Object.fromEntries(leaders.week(1).map(result => [result.category, result]));
  const weekTwo = Object.fromEntries(leaders.week(2).map(result => [result.category, result]));
  assert.deepEqual(weekOne.PTS, { category: "PTS", names: ["Alpha", "Bravo"], value: 25 });
  assert.deepEqual(weekTwo.PTS, { category: "PTS", names: ["Alpha"], value: 10 });
  assert.deepEqual(weekTwo.TO, { category: "TO", names: ["Alpha"], value: 1 });
  assert.ok(!weekOne.PTS.names.includes("Added last week"));
});

test("a percentage has no leader when nobody attempted a shot", () => {
  const noAttempts = [{ number: 1, players: [player(1, "Alpha", 1, { FGM: 0, FGA: 0, FTM: 0, FTA: 0 })] }];
  const leaders = new TeamLeaders(noAttempts, CATEGORIES).week(1);
  assert.deepEqual(leaders.find(result => result.category === "FG%"),
    { category: "FG%", names: [], value: null });
});
