import assert from "node:assert/strict";
import test from "node:test";

import { ProjectedPlayoffBracket } from "../../web/js/shared/projected-playoff-bracket.js";

test("projected six-team bracket uses average finish and the standard bye paths", () => {
  const standings = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
  const chances = {
    Alpha: { place: 2.2 },
    Bravo: { place: 1.4 },
    Charlie: { place: 4.5 },
    Delta: { place: 3.1 },
    Echo: { place: 5.8 },
    Foxtrot: { place: 4.0 },
  };

  const bracket = ProjectedPlayoffBracket.build(standings, chances);

  assert.deepEqual(bracket.seeds.map(row => row.team),
    ["Bravo", "Alpha", "Delta", "Foxtrot", "Charlie", "Echo"]);
  assert.deepEqual(bracket.firstRound.map(game => game.teams.map(row => row.seed)), [[4, 5], [3, 6]]);
  assert.deepEqual(bracket.semifinals.map(game => [game.team.seed, game.opponent]), [
    [1, "Winner of #4 vs #5"],
    [2, "Winner of #3 vs #6"],
  ]);
});

test("projected seed ties preserve current ESPN standings order", () => {
  const standings = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
  const chances = Object.fromEntries(standings.map(team => [team, { place: 3.5 }]));

  assert.deepEqual(ProjectedPlayoffBracket.seeds(standings, chances).map(row => row.team), standings);
});

test("bracket waits until all six average-finish projections are present", () => {
  const standings = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];
  const chances = Object.fromEntries(standings.slice(0, 5).map((team, i) => [team, { place: i + 1 }]));
  chances.Foxtrot = { place: null };

  assert.equal(ProjectedPlayoffBracket.build(standings, chances), null);
  assert.equal(ProjectedPlayoffBracket.build(standings.slice(0, 5), chances), null);
});
