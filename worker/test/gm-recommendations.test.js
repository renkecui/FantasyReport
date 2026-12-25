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

test("waiver ideas protect core, highly rostered, and established players", () => {
  const league = leagueData();
  const roster = league.roster("A");
  roster[0].name = "Jaylen Brown";
  roster[0].percent_rostered = 97;
  roster[1].name = "Josh Giddey";
  roster[1].stats = stats({ PTS: 10, AST: 9, REB: 7, MIN: 29 });
  roster[1].percent_rostered = 94;
  const fringe = player("Recent fringe player", "BBB", { PTS: 6, AST: 1, MIN: 14 },
    { percent_rostered: 3, acquisition_type: "ADD", acquired_at: Date.parse("2026-11-29T12:00:00Z") });
  roster.push(fringe);

  const gm = new GmRecommendations(league, { now: new Date("2026-11-30T12:00:00Z") });
  const profiles = new Map(gm.dropProfiles("A").map(profile => [profile.player.name, profile]));
  const ideas = gm.recommendWaivers("A");

  assert.equal(profiles.get("Jaylen Brown").protected, true);
  assert.equal(profiles.get("Josh Giddey").protected, true);
  assert.equal(profiles.get("Recent fringe player").protected, false);
  assert.ok(ideas.length > 0);
  assert.ok(ideas.every(idea => idea.drop.name === "Recent fringe player"));
});

test("waiver drop screening credits a player's history with that fantasy team", () => {
  const league = leagueData();
  const held = player("Held role player", "BBB", { PTS: 11, AST: 4, MIN: 25 }, { percent_rostered: 25 });
  league.roster("A").push(held);
  for (let week = 1; week <= 6; week++) {
    league.data.weeks.unshift({ number: week, final: true, rows: [], players: { A: [{ name: held.name }] } });
  }
  const gm = new GmRecommendations(league, { now: new Date("2026-11-30T12:00:00Z") });

  assert.equal(gm.teamTenureWeeks("A", held), 6);
  assert.equal(gm.dropProfiles("A").find(profile => profile.player === held).protected, true);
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
  for (const idea of ideas.filter(idea => idea.format === "1-for-2")) {
    const single = idea.receives.length === 1 ? idea.receives[0] : idea.sends[0];
    const pair = idea.receives.length === 2 ? idea.receives : idea.sends;
    const singleValue = gm.valuePercentiles.get(single);
    const pairValues = pair.map(player => gm.valuePercentiles.get(player)).sort((a, b) => b - a);
    assert.ok(singleValue - pairValues[0] >= .03 - 1e-9,
      "the lone player must be meaningfully higher ranked than both package players");
    assert.ok(pairValues[1] > .27, "both players in a package must carry useful trade value");
  }
});

test("trade menus aim for three straight swaps and three packages", () => {
  const league = leagueData();
  for (const team of league.teamNames) {
    league.roster(team).push(player(`${team} extra`, `${team}XX`, { PTS: 12, AST: 4 }));
  }
  const gm = new GmRecommendations(league, { now: new Date("2026-11-30T12:00:00Z") });
  // Isolate the presentation mix from the fairness filter: enough qualifying alternatives of
  // both formats should result in an even six-card menu.
  let score = 100;
  gm.tradeChoice = (partner, receives, sends) => ({
    partner, receives, sends, receive: receives[0], send: sends[0],
    format: receives.length === sends.length ? "1-for-1" : "1-for-2",
    categories: [{ category: "AST" }], partnerCategories: [],
    ownGain: 1, partnerGain: 0, valueGap: 0, score: score--,
  });
  const ideas = gm.recommendTrades("A");
  const formats = ideas.reduce((counts, idea) => {
    counts[idea.format] = (counts[idea.format] || 0) + 1;
    return counts;
  }, {});
  assert.equal(ideas.length, 6);
  assert.deepEqual(formats, { "1-for-1": 3, "1-for-2": 3 });
});

test("a lower-ranked lone player cannot command two higher-ranked players", () => {
  const gm = new GmRecommendations(leagueData(), { now: new Date("2026-11-30T12:00:00Z") });
  const [lower, higher, highest] = gm.players.slice(0, 3);
  gm.valuePercentiles = new Map(gm.players.map(player => [player, .35]));
  gm.valuePercentiles.set(lower, .4);
  gm.valuePercentiles.set(higher, .55);
  gm.valuePercentiles.set(highest, .7);
  gm.fitGain = () => 1;
  gm.fitCategories = () => [{ category: "AST", gain: 1 }];
  assert.equal(gm.tradeChoice("B", [lower], [higher, highest], [], []), null);
});
