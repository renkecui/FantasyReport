import assert from "node:assert/strict";
import { test } from "node:test";
import { League } from "../../web/js/state/league.js";
import { WeekProjection } from "../../web/js/state/week-projection.js";

function fixture() {
  return Object.assign(Object.create(League.prototype), { data: {
    categories: ["PTS", "TO", "FG%"], lower_is_better: ["TO"],
    weeks: [
      { number: 1, final: true, rows: [
        { team: "A", opponent: "B", result: "W", stats: { PTS: 100, TO: 10, "FG%": 0.4 } },
        { team: "B", opponent: "A", result: "L", stats: { PTS: 90, TO: 12, "FG%": 0.5 } },
      ] },
      { number: 2, final: true, rows: [
        // ESPN decided the 1-1-1 category tie in A's favor.
        { team: "A", opponent: "B", result: "W", cat_wins: 1, cat_losses: 1, cat_ties: 1,
          stats: { PTS: 80, TO: 8, "FG%": 0.5 } },
        { team: "B", opponent: "A", result: "L", cat_wins: 1, cat_losses: 1, cat_ties: 1,
          stats: { PTS: 110, TO: 11, "FG%": 0.5 } },
      ] },
      { number: 3, final: false, rows: [
        { team: "A", opponent: "B", result: "Live", stats: { PTS: 9999 } },
      ] },
    ],
    win_chance: { week: 3, simulations: 10000, teams: {
      A: { win: 0.63, projected: { PTS: 125 }, categories: { PTS: 0.72 } },
      B: { win: 0.37, projected: { PTS: 115 }, categories: { PTS: 0.28 } },
    } },
  } });
}

test("defaults to the live week and preserves its published forecasts", () => {
  const league = fixture(), view = new WeekProjection(league);
  assert.equal(view.week.number, 3);
  assert.equal(view.available, true);
  assert.deepEqual(view.of("A"), league.data.win_chance.teams.A);
  assert.deepEqual(view.average("A"), { PTS: 90, TO: 9, "FG%": 0.45 });
});

test("completed matchups use the official winner, including a category-score tiebreak", () => {
  const view = new WeekProjection(fixture(), "2");
  assert.equal(view.available, true);
  assert.equal(view.of("A").win, 1);
  assert.equal(view.of("B").win, 0);
  assert.deepEqual(view.of("A").projected, { PTS: 80, TO: 8, "FG%": 0.5 });
  assert.deepEqual(view.of("A").categories, { PTS: 0, TO: 1, "FG%": 0.5 });
  assert.deepEqual(view.of("B").categories, { PTS: 1, TO: 0, "FG%": 0.5 });
  assert.equal(view.of("Absent"), undefined);
});

test("historical averages exclude the selected week, later weeks, and bye weeks", () => {
  const league = fixture();
  assert.deepEqual(new WeekProjection(league, 2).average("A"), { PTS: 100, TO: 10, "FG%": 0.4 });
  assert.deepEqual(new WeekProjection(league, 1).average("A"), {});
  league.data.weeks[0].rows = league.data.weeks[0].rows.filter(r => r.team !== "A");
  assert.deepEqual(new WeekProjection(league, 3).average("A"), { PTS: 80, TO: 8, "FG%": 0.5 });
});

test("an actual tied matchup stays tied; zero and missing category values are distinct", () => {
  const league = fixture();
  for (const row of league.data.weeks[1].rows) {
    row.result = "T";
    row.stats.TO = 0;
  }
  delete league.data.weeks[1].rows[1].stats["FG%"];
  const view = new WeekProjection(league, 2);
  assert.equal(view.of("A").win, 0.5);
  assert.equal(view.of("B").win, 0.5);
  assert.equal(view.of("A").categories.TO, 0.5);
  assert.equal(view.of("A").categories["FG%"], undefined);
});

test("past results work without forecasts, and all-final seasons default to the latest week", () => {
  const league = fixture();
  league.data.weeks.pop();
  delete league.data.win_chance;
  const view = new WeekProjection(league);
  assert.equal(view.week.number, 2);
  assert.equal(view.available, true);
  assert.equal(view.of("A").win, 1);
});

test("invalid routes fall back to the live week; mismatched forecasts and empty seasons stay empty", () => {
  const league = fixture();
  assert.equal(new WeekProjection(league, "999").week.number, 3);
  league.data.win_chance.week = 2;
  assert.equal(new WeekProjection(league).available, false);
  assert.equal(new WeekProjection(league).of("A"), undefined);
  league.data.weeks = [];
  const view = new WeekProjection(league);
  assert.equal(view.week, undefined);
  assert.equal(view.available, false);
  assert.deepEqual(view.average("A"), {});
});
