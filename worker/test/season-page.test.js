import assert from "node:assert/strict";
import { test } from "node:test";
import { SeasonPage } from "../../web/js/pages/season-page.js";
import { League } from "../../web/js/state/league.js";

// Minimal DOM for rendering the two highlight sections without browser dependencies.
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; }
  setAttribute(key, value) { this.attrs[key] = value; }
  append(child) { this.children.push(child); }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(" "); }
}

function fixture() {
  const player = (id, name, pts, period) => ({
    id, name, games: 1, totals: { PTS: pts }, performances: [{ period, stats: { PTS: pts } }],
  });
  const league = Object.assign(Object.create(League.prototype), { data: {
    teams: [{ name: "A" }],
    season: [{ team: "A", stats: { PTS: 80 } }],
    season_completed: [{ team: "A", stats: { PTS: 40 } }],
    weeks: [
      { number: 1, final: true, players: { A: [
        player(1, "Former leader", 30, 1), player(2, "Current leader", 10, 2),
      ] } },
      { number: 2, final: false, players: { A: [player(2, "Current leader", 40, 8)] } },
    ],
  } });
  return Object.assign(Object.create(SeasonPage.prototype), { league, prefs: {} });
}

test("season highlights include the current week for every table-toggle combination", t => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalNode = Object.getOwnPropertyDescriptor(globalThis, "Node");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: tag => new Element(tag) } });
  Object.defineProperty(globalThis, "Node", { configurable: true, value: Element });
  t.after(() => {
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else delete globalThis.document;
    if (originalNode) Object.defineProperty(globalThis, "Node", originalNode);
    else delete globalThis.Node;
  });

  const page = fixture();
  for (const currentWeek of ["include", "exclude"]) {
    for (const seasonStats of ["total", "perWeek"]) {
      for (const mode of ["stats", "ranks"]) {
        page.prefs = { currentWeek, seasonStats, mode };
        const leaders = page.statLeaders().children[1].children[0];
        const performances = page.bestPerformances().children[1].children[0];
        assert.equal(leaders.textContent.replace(/\s+/g, " "), "PTS Current leader 50");
        assert.equal(performances.textContent.replace(/\s+/g, " "), "PTS 40 Current leader Week 2");
        // The same Include / Exclude control must still filter the season table.
        assert.equal(page.rows()[0].stats.PTS, currentWeek === "include" ? 80 : 40);
      }
    }
  }

  page.league.data.weeks = [];
  assert.equal(page.statLeaders(), null);
  assert.equal(page.bestPerformances(), null);
});
