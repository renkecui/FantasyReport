import assert from "node:assert/strict";
import { test } from "node:test";
import { BestPerformanceCards } from "../../web/js/components/best-performances.js";
import { BestPerformances } from "../../web/js/state/best-performances.js";

const game = (period, stats) => ({ period, stats });
const player = (id, name, performances) => ({ id, name, performances });
const weeks = [
  { number: 1, players: {
    Alpha: [player(1, "One", [
      game(1, { PTS: 30, REB: 8, AST: 4, STL: 2, BLK: 1, "3PM": 4, TO: 5 }),
      game(3, { PTS: 10, REB: 3, AST: 2, STL: 0, BLK: 0, "3PM": 4, TO: 1 }),
    ])],
    Bravo: [player(2, "Two", [game(2, { PTS: 25, REB: 12, AST: 7, STL: 1, BLK: 3, "3PM": 4, TO: 4 })])],
  } },
  { number: 2, players: {
    Alpha: [player(1, "One", [game(8, { PTS: 22, REB: 6, AST: 11, STL: 4, BLK: 0, "3PM": 2, TO: 6 })])],
  } },
];

test("league season records use individual games and preserve credited fantasy teams and weeks", () => {
  const records = Object.fromEntries(BestPerformances.forLeague(weeks).season()
    .map(result => [result.category, result]));
  assert.deepEqual(records.PTS, {
    category: "PTS", value: 30,
    entries: [{ id: 1, name: "One", team: "Alpha", week: 1, period: 1,
      stats: { PTS: 30, REB: 8, AST: 4, STL: 2, BLK: 1, "3PM": 4, TO: 5 }, value: 30 }],
  });
  assert.equal(records.AST.value, 11);
  assert.equal(records.AST.entries[0].week, 2);
  assert.equal(records.TO.value, 6);
  assert.equal(records.TO.entries[0].name, "One");
});

test("weekly records include every tied single-game performance", () => {
  const records = Object.fromEntries(BestPerformances.forLeague(weeks).week(1)
    .map(result => [result.category, result]));
  assert.equal(records["3PM"].value, 4);
  assert.deepEqual(records["3PM"].entries.map(entry => [entry.name, entry.team]),
    [["One", "Alpha"], ["Two", "Bravo"]]);
  assert.equal(records.TO.value, 5);
  assert.equal(records.TO.entries[0].name, "One");
  assert.equal(records.AST.entries[0].name, "Two");
});

test("single-team records omit league team context", () => {
  const teamWeeks = weeks.map(week => ({ number: week.number, players: week.players.Alpha || [] }));
  const record = new BestPerformances(teamWeeks).season().find(result => result.category === "PTS");
  assert.equal(record.entries[0].team, null);
});

test("league record tie counts group repeat record games by player", () => {
  const players = BestPerformanceCards.players([
    { id: 1, name: "One", team: "Alpha", week: 1 },
    { id: 1, name: "One", team: "Alpha", week: 2 },
    { id: 2, name: "Two", team: "Bravo", week: 2 },
  ]);
  assert.equal(players.length, 2);
  assert.deepEqual(players[0].teams, ["Alpha"]);
  assert.deepEqual(players[0].weeks, [1, 2]);
});
