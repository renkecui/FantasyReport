import assert from "node:assert/strict";
import { test } from "node:test";
import { League } from "../../web/js/state/league.js";

const league = Object.assign(Object.create(League.prototype), {
  data: {
    teams: [{ name: "Alpha" }, { name: "Bravo" }],
    rosters: {
      Alpha: [{ name: "First Player" }],
      Bravo: [{ name: "Second Player" }],
    },
  },
});

test("finds a player's current fantasy team", () => {
  assert.equal(league.playerTeam("Second Player"), "Bravo");
  assert.equal(league.playerTeam("Former Player"), null);
});
