import assert from "node:assert/strict";
import { test } from "node:test";
import { TeamLeaders } from "../../web/js/state/team-leaders.js";

const CATEGORIES = ["FG%", "FT%", "3PM", "REB", "AST", "STL", "BLK", "TO", "PTS"];
const week = (games, totals) => ({ games, totals });
const players = [
  { name: "Alpha", weeks: {
    1: week(2, { FGM: 5, FGA: 10, FTM: 2, FTA: 4, "3PM": 3, REB: 10, AST: 8, STL: 2, BLK: 1, TO: 4, PTS: 25 }),
    2: week(1, { FGM: 4, FGA: 5, FTM: 3, FTA: 3, "3PM": 2, REB: 5, AST: 4, STL: 1, BLK: 2, TO: 1, PTS: 10 }),
  } },
  { name: "Bravo", weeks: {
    1: week(2, { FGM: 4, FGA: 5, FTM: 5, FTA: 6, "3PM": 4, REB: 12, AST: 5, STL: 3, BLK: 0, TO: 2, PTS: 25 }),
  } },
  { name: "No games", weeks: {} },
];

test("season leaders sum weeks and combine shooting makes and attempts", () => {
  const leaders = new TeamLeaders(players, [{ number: 1 }, { number: 2 }], CATEGORIES, ["TO"]).season();
  const byCategory = Object.fromEntries(leaders.map(result => [result.category, result]));
  assert.deepEqual(byCategory.PTS, { category: "PTS", names: ["Alpha"], value: 35 });
  assert.deepEqual(byCategory["FG%"], { category: "FG%", names: ["Bravo"], value: 0.8 });
  assert.deepEqual(byCategory.TO, { category: "TO", names: ["Bravo"], value: 2 });
});

test("weekly leaders include ties and exclude players without a game", () => {
  const leaders = new TeamLeaders(players, [{ number: 1 }, { number: 2 }], CATEGORIES, ["TO"]);
  const weekOne = Object.fromEntries(leaders.week(1).map(result => [result.category, result]));
  const weekTwo = Object.fromEntries(leaders.week(2).map(result => [result.category, result]));
  assert.deepEqual(weekOne.PTS, { category: "PTS", names: ["Alpha", "Bravo"], value: 25 });
  assert.deepEqual(weekTwo.PTS, { category: "PTS", names: ["Alpha"], value: 10 });
  assert.deepEqual(weekTwo.TO, { category: "TO", names: ["Alpha"], value: 1 });
});

test("a percentage has no leader when nobody attempted a shot", () => {
  const roster = [{ name: "Alpha", weeks: { 1: week(1, { FGM: 0, FGA: 0, FTM: 0, FTA: 0 }) } }];
  const leaders = new TeamLeaders(roster, [{ number: 1 }], CATEGORIES).week(1);
  assert.deepEqual(leaders.find(result => result.category === "FG%"),
    { category: "FG%", names: [], value: null });
});
