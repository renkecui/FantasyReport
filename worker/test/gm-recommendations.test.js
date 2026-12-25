import assert from "node:assert/strict";
import { test } from "node:test";
import { GmRecommendations } from "../../web/js/state/gm-recommendations.js";

const stats = ({ PTS, AST, REB = 5, MIN = 28, FG = .48, FT = .78, TO = 2 }) => ({
  MIN, FGM: FG * 10, FGA: 10, "FG%": FG, FTM: FT * 4, FTA: 4, "FT%": FT,
  "3PM": 2, REB, AST, STL: 1, BLK: .5, TO, PTS,
});
const player = (name, nba_team, values, extra = {}) => ({
  slot: "Bench", name, nba_team, positions: "PG", status: "", stats: stats(values), ...extra,
});

function leagueData() {
  const rosters = {
    A: [player("A scorer", "AAA", { PTS: 24, AST: 1 }), player("A reserve", "BBB", { PTS: 7, AST: 2, MIN: 16 })],
    B: [player("B passer", "CCC", { PTS: 10, AST: 10 }), player("B wing", "DDD", { PTS: 20, AST: 2 })],
    C: [player("C one", "EEE", { PTS: 18, AST: 5 }), player("C two", "FFF", { PTS: 15, AST: 6 })],
    D: [player("D one", "GGG", { PTS: 17, AST: 5 }), player("D two", "HHH", { PTS: 14, AST: 7 })],
  };
  const ranks = {
    A: { PTS: 1, AST: 4 }, B: { PTS: 4, AST: 1 }, C: { PTS: 2, AST: 3 }, D: { PTS: 3, AST: 2 },
  };
  const categories = ["PTS", "AST"];
  const season = Object.keys(rosters).map(team => ({ team, weeks: 5, ranks: ranks[team], stats: { PTS: 500, AST: 100 } }));
  const projections = {
    A: { projected: { PTS: 90, AST: 35 }, categories: { PTS: .3, AST: .7 } },
    B: { projected: { PTS: 105, AST: 31 }, categories: { PTS: .7, AST: .3 } },
  };
  const games = [
    ["2026-12-01T00:00:00Z", "WAV", "AAA"],
    ["2026-12-02T00:00:00Z", "WAV", "BBB"],
    ["2026-12-03T00:00:00Z", "WAV", "CCC"],
    ["2026-12-04T00:00:00Z", "WAV", "DDD"],
  ].map(([start, away, home]) => ({ start, away, home }));
  const free_agents = [
    player("Streamer", "WAV", { PTS: 15, AST: 4 }),
    player("No games", "ZZZ", { PTS: 30, AST: 9 }),
    player("Unavailable", "WAV", { PTS: 25, AST: 8 }, { status: "O" }),
  ];
  const data = {
    categories, lower_is_better: [], teams: Object.keys(rosters).map(name => ({ name })), rosters,
    free_agents, nba_games: games, fantasy_weeks: [{ number: 6, start: "2026-11-30", end: "2026-12-06" }],
    weeks: [{ number: 6, final: false, rows: [
      { team: "A", opponent: "B" }, { team: "B", opponent: "A" },
    ] }], win_chance: { week: 6, teams: projections }, season, season_completed: season,
  };
  return {
    data, categories, lowerIsBetter: [], teamNames: Object.keys(rosters), liveWeek: data.weeks[0],
    roster: team => rosters[team],
  };
}

test("waiver ideas use the projected matchup, games left, and healthy free agents", () => {
  const gm = new GmRecommendations(leagueData(), { now: new Date("2026-11-30T12:00:00Z") });
  assert.equal(gm.matchupNeeds("A")[0].category, "PTS");
  const ideas = gm.recommendWaivers("A");
  assert.ok(ideas.length > 0);
  assert.equal(ideas[0].add.name, "Streamer");
  assert.equal(ideas[0].addGames, 4);
  assert.ok(!ideas.some(idea => ["No games", "Unavailable"].includes(idea.add.name)));
  assert.ok(ideas[0].categories.some(category => category.category === "PTS"));
});

test("trade ideas target season weaknesses and keep player values close", () => {
  const gm = new GmRecommendations(leagueData(), { now: new Date("2026-11-30T12:00:00Z") });
  const byName = new Map(gm.players.map(player => [player.name, player]));
  gm.valuePercentiles = new Map([
    [byName.get("A scorer"), .55], [byName.get("A reserve"), .35],
    [byName.get("B passer"), .59], [byName.get("B wing"), .8],
    ...gm.players.filter(player => !["A scorer", "A reserve", "B passer", "B wing"].includes(player.name))
      .map(player => [player, .7]),
  ]);
  assert.equal(gm.seasonNeeds("A")[0].category, "AST");
  const ideas = gm.recommendTrades("A");
  assert.ok(ideas.length > 0);
  assert.ok(ideas.every(idea => idea.partner !== "A" && idea.valueGap <= .2));
  assert.ok(ideas.every(idea => idea.receives.length >= 1 && idea.sends.length >= 1));
  assert.ok(ideas[0].categories.some(category => category.category === "AST"));
  assert.ok(ideas.some(idea => idea.format === "1-for-1"), "straight swaps should remain available");
  assert.ok(ideas.some(idea => idea.format === "1-for-2"), "a fair uneven package should be included");
});
