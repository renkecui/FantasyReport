import { NbaSchedule } from "./nba-schedule.js";

/** Category-fit recommendations for the GM page. Waivers optimize the live matchup and games
 * left; trades optimize season-long category fit for both teams while keeping player values close. */
export class GmRecommendations {
  static PERCENT = new Set(["FG%", "FT%"]);
  static UNAVAILABLE = new Set(["O", "IR", "SUSP"]);

  constructor(league, { now = new Date() } = {}) {
    this.league = league;
    this.data = league.data || {};
    this.now = now;
    this.categories = league.categories || this.data.categories || [];
    this.lower = new Set(league.lowerIsBetter || this.data.lower_is_better || []);
    this.week = league.liveWeek;
    this.chance = this.data.win_chance?.teams || {};
    this.schedule = new NbaSchedule(this.data);
    this.scheduleWeek = this.schedule.weeks.find(w => w.number === this.week?.number);
    this.rostered = this.teamNames().flatMap(team => this.roster(team).map(player => ({ team, player })));
    this.players = this.rostered.map(x => x.player);
    this.freeAgents = this.data.free_agents || [];
    this.pool = [...this.players, ...this.freeAgents].filter(p => this.number(p, "MIN") > 0);
    this.baselines = this.percentageBaselines(this.pool);
    this.distributions = new Map();
    this.valuePercentiles = this.playerValuePercentiles();
    this.poolValuePercentiles = this.percentiles(this.pool.map(player => ({ player, value: this.playerValue(player) })));
  }

  teamNames() { return this.league.teamNames || (this.data.teams || []).map(t => t.name); }
  roster(team) { return this.league.roster ? this.league.roster(team) : (this.data.rosters?.[team] || []); }
  number(player, stat) { return Number(player?.stats?.[stat]) || 0; }

  percentageBaselines(players) {
    const rate = (made, attempted) => {
      const totals = players.reduce((out, p) => {
        out.made += this.number(p, made); out.attempted += this.number(p, attempted); return out;
      }, { made: 0, attempted: 0 });
      return totals.attempted ? totals.made / totals.attempted : 0;
    };
    return { "FG%": rate("FGM", "FGA"), "FT%": rate("FTM", "FTA") };
  }

  /** A player's per-game contribution in a category. Shooting rates are weighted by attempts. */
  categoryValue(player, category) {
    if (category === "FG%") return (this.number(player, "FG%") - this.baselines[category]) * this.number(player, "FGA");
    if (category === "FT%") return (this.number(player, "FT%") - this.baselines[category]) * this.number(player, "FTA");
    const value = this.number(player, category);
    return this.lower.has(category) ? -value : value;
  }

  distribution(category) {
    if (this.distributions.has(category)) return this.distributions.get(category);
    const values = this.pool.map(p => this.categoryValue(p, category));
    const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length);
    const result = { mean, sd: Math.sqrt(variance) || 1 };
    this.distributions.set(category, result);
    return result;
  }

  z(player, category) {
    const { mean, sd } = this.distribution(category);
    return (this.categoryValue(player, category) - mean) / sd;
  }

  /** NBA games that have not tipped off yet in the fantasy week in progress. */
  gamesLeft(nbaTeam) {
    if (!this.scheduleWeek || !nbaTeam) return 0;
    return this.schedule.games.filter(game => game.start && new Date(game.start) > this.now
      && game.day >= this.scheduleWeek.start && game.day <= this.scheduleWeek.end
      && (game.away === nbaTeam || game.home === nbaTeam)).length;
  }

  matchup(team) {
    const row = this.week?.rows?.find(r => r.team === team);
    return row ? { row, opponent: row.opponent, mine: this.chance[team], theirs: this.chance[row.opponent] } : null;
  }

  projectedSpread(category) {
    const values = Object.values(this.chance).map(t => Number(t.projected?.[category])).filter(Number.isFinite);
    if (values.length < 2) return 1;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length) || 1;
  }

  /** The matchup categories where an incremental move has the most leverage. */
  matchupNeeds(team) {
    const matchup = this.matchup(team);
    if (!matchup?.mine?.projected || !matchup?.theirs?.projected) return [];
    return this.categories.map(category => {
      const mine = Number(matchup.mine.projected[category]);
      const theirs = Number(matchup.theirs.projected[category]);
      const chance = Number(matchup.mine.categories?.[category]);
      const deficit = this.lower.has(category) ? mine - theirs : theirs - mine;
      const gap = Math.max(0, deficit) / this.projectedSpread(category);
      const leverage = Number.isFinite(chance) ? Math.max(0.08, 1 - Math.abs(chance - 0.5) * 2) : 0.5;
      let weight = 0.25 + 1.5 * leverage + 0.75 * Math.min(2, gap) + (chance < 0.5 ? 0.25 : 0);
      if (chance > 0.88 || (chance < 0.08 && gap > 1.5)) weight *= 0.25;
      return { category, mine, theirs, chance: Number.isFinite(chance) ? chance : null, deficit, weight };
    }).sort((a, b) => b.weight - a.weight);
  }

  playerValue(player) {
    const categoryValue = this.categories.reduce((sum, category) => sum + this.z(player, category), 0);
    return categoryValue + 0.35 * this.minutesZ(player);
  }

  minutesZ(player) {
    const { mean, sd } = this.distribution("MIN");
    return (this.number(player, "MIN") - mean) / sd;
  }

  /** A role-and-production check for trade-market context. Category fit is evaluated separately,
   * so an efficient low-usage specialist cannot become the centerpiece of an implausible package
   * solely because he fills one or two categories. */
  productionValue(player) {
    const counting = ["3PM", "REB", "AST", "STL", "BLK", "PTS"]
      .filter(category => this.categories.includes(category));
    return counting.reduce((sum, category) => sum + this.z(player, category), 0)
      + 0.7 * this.minutesZ(player);
  }

  percentiles(scored) {
    const out = new Map();
    for (const { player, value } of scored) {
      if (scored.length < 2) { out.set(player, 0.5); continue; }
      const below = scored.filter(x => x.value < value - 1e-9).length;
      const tied = scored.filter(x => Math.abs(x.value - value) <= 1e-9).length;
      out.set(player, (below + (tied - 1) / 2) / (scored.length - 1));
    }
    return out;
  }

  playerValuePercentiles() {
    const category = this.percentiles(this.players.map(player => ({ player, value: this.playerValue(player) })));
    const production = this.percentiles(this.players.map(player => ({ player, value: this.productionValue(player) })));
    return new Map(this.players.map(player => [player,
      0.25 * (category.get(player) ?? 0.5) + 0.75 * (production.get(player) ?? 0.5)]));
  }

  playerRank(player) {
    const value = this.valuePercentiles.get(player);
    if (value == null) return null;
    return 1 + this.players.filter(other => (this.valuePercentiles.get(other) ?? -Infinity) > value + 1e-9).length;
  }

  percentRostered(player) {
    const percent = Number(player?.percent_rostered);
    return player?.percent_rostered == null || !Number.isFinite(percent) ? null : Math.max(0, Math.min(1, percent / 100));
  }

  samePlayer(a, b) {
    const aId = Number(a?.id), bId = Number(b?.id);
    return aId > 0 && bId > 0 ? aId === bId : a?.name === b?.name;
  }

  /** Weeks this player has been contributing to this fantasy team. ESPN's acquisition timestamp
   * wins when available; historical credited lineups are the fallback for older league files. */
  teamTenureWeeks(team, player) {
    let acquiredWeeks = 0;
    const raw = player?.acquired_at;
    const numeric = Number(raw);
    const acquired = Number.isFinite(numeric) && numeric > 0
      ? new Date(numeric < 1e12 ? numeric * 1000 : numeric)
      : raw ? new Date(raw) : null;
    if (acquired && !Number.isNaN(acquired.getTime()) && acquired <= this.now) {
      acquiredWeeks = Math.max(1, Math.floor((this.now - acquired) / (7 * 24 * 60 * 60 * 1000)) + 1);
    }
    const creditedWeeks = (this.data.weeks || []).filter(week =>
      (week.players?.[team] || []).some(entry => this.samePlayer(entry, player))).length;
    return Math.max(acquiredWeeks, creditedWeeks);
  }

  /** Strictly screen drop candidates before considering this week's category and schedule boost.
   * The bottom third of a roster is only a starting point: widely rostered players, high-usage
   * producers, established contributors and useful drafted players remain protected. */
  dropProfiles(team) {
    const roster = this.roster(team);
    const byValue = [...roster].sort((a, b) =>
      (this.poolValuePercentiles.get(b) ?? 0) - (this.poolValuePercentiles.get(a) ?? 0));
    const teamRanks = new Map(byValue.map((player, index) => [player, index + 1]));
    const bottomSlots = Math.max(3, Math.ceil(roster.length * 0.35));
    return roster.map(player => {
      const poolValue = this.poolValuePercentiles.get(player) ?? this.valuePercentiles.get(player) ?? 0;
      const percentRostered = this.percentRostered(player);
      const tenureWeeks = this.teamTenureWeeks(team, player);
      const minutes = this.number(player, "MIN");
      const primaryProduction = this.number(player, "PTS") >= 16.5 || this.number(player, "AST") >= 6.5
        || this.number(player, "REB") >= 8.5
        || this.number(player, "STL") + this.number(player, "BLK") >= 2;
      const coreRole = minutes >= 29 || (minutes >= 26 && primaryProduction);
      const acquisitionType = String(player.acquisition_type || "").toUpperCase();
      const teamRank = teamRanks.get(player) || roster.length;
      const bottomOfRoster = teamRank > Math.max(0, roster.length - bottomSlots);
      const highOwnership = percentRostered != null && percentRostered >= 0.6;
      const strongValue = poolValue >= 0.62;
      const established = tenureWeeks >= 6 && (poolValue >= 0.25 || minutes >= 24);
      const drafted = acquisitionType.includes("DRAFT") && (poolValue >= 0.2 || minutes >= 22);
      const protectedPlayer = !bottomOfRoster || highOwnership || strongValue || coreRole || established || drafted;
      const protection = 0.38 * poolValue + 0.25 * (percentRostered ?? 0)
        + 0.15 * Math.min(1, tenureWeeks / 8) + 0.12 * Math.min(1, minutes / 30)
        + (acquisitionType.includes("DRAFT") ? 0.1 : 0);
      return { player, teamRank, teamSize: roster.length, poolValue, percentRostered, tenureWeeks,
        acquisitionType, coreRole, protection, protected: protectedPlayer };
    });
  }

  /** Favorable raw weekly change, used only to explain a waiver move. */
  waiverDelta(add, drop, category, addGames, dropGames) {
    if (GmRecommendations.PERCENT.has(category)) {
      return this.categoryValue(add, category) * addGames - this.categoryValue(drop, category) * dropGames;
    }
    const raw = this.number(add, category) * addGames - this.number(drop, category) * dropGames;
    return this.lower.has(category) ? -raw : raw;
  }

  recommendWaivers(team, limit = 5) {
    const needs = this.matchupNeeds(team);
    if (!needs.length || !this.freeAgents.length || !this.scheduleWeek) return [];
    const rosteredNames = new Set(this.players.map(p => p.name));
    const dropCandidates = this.dropProfiles(team).filter(profile => !profile.protected)
      .sort((a, b) => a.protection - b.protection).slice(0, 6);
    const addCandidates = this.freeAgents.filter(p => !rosteredNames.has(p.name)
      && !GmRecommendations.UNAVAILABLE.has(p.status) && this.number(p, "MIN") >= 8 && this.gamesLeft(p.nba_team) > 0);
    const choices = [];
    for (const add of addCandidates) for (const dropProfile of dropCandidates) {
      const drop = dropProfile.player;
      const addGames = this.gamesLeft(add.nba_team), dropGames = this.gamesLeft(drop.nba_team);
      const gains = needs.map(need => {
        const delta = this.waiverDelta(add, drop, need.category, addGames, dropGames);
        return { ...need, delta, normalized: delta / this.distribution(need.category).sd };
      });
      const totalWeight = needs.reduce((sum, need) => sum + need.weight, 0) || 1;
      let score = gains.reduce((sum, gain) => sum + gain.weight * gain.normalized, 0) / totalWeight;
      if (add.status === "DTD") score *= 0.8;
      const addValue = this.playerValue(add), dropValue = this.playerValue(drop);
      const addPoolValue = this.poolValuePercentiles.get(add) ?? 0;
      const longTermGap = dropProfile.poolValue - addPoolValue;
      if (longTermGap > 0.12 || dropValue > addValue + 0.6) continue;
      score -= Math.max(0, longTermGap) * 1.5 + dropProfile.protection * 0.2;
      const categories = gains.filter(g => g.normalized > 0.05)
        .sort((a, b) => b.weight * b.normalized - a.weight * a.normalized).slice(0, 3);
      if (categories.length && score > 0.05) {
        choices.push({ add, drop, addGames, dropGames, categories, score, dropProfile });
      }
    }
    choices.sort((a, b) => b.score - a.score);
    const result = [], adds = new Set(), dropUses = new Map();
    for (const choice of choices) {
      if (adds.has(choice.add.name) || (dropUses.get(choice.drop.name) || 0) >= 2) continue;
      adds.add(choice.add.name); dropUses.set(choice.drop.name, (dropUses.get(choice.drop.name) || 0) + 1);
      result.push(choice);
      if (result.length === limit) break;
    }
    return result;
  }

  seasonRow(team) {
    const completed = (this.data.season_completed || []).find(row => row.team === team);
    return completed?.weeks ? completed : (this.data.season || []).find(row => row.team === team);
  }

  /** Long-term category needs, based on ranks against the whole league. */
  seasonNeeds(team) {
    const row = this.seasonRow(team), count = this.teamNames().length;
    if (!row?.ranks) return [];
    return this.categories.map(category => {
      const rank = Number(row.ranks[category]) || count;
      const weakness = count < 2 ? 0.5 : (rank - 1) / (count - 1);
      return { category, rank, value: row.stats?.[category], weight: 0.35 + 1.65 * weakness ** 1.35 };
    }).sort((a, b) => b.weight - a.weight);
  }

  packagePlayers(players) { return (Array.isArray(players) ? players : [players]).filter(Boolean); }

  /** Two-player packages are discounted for the extra roster spot instead of being valued as the
   * simple sum of two players. That keeps two ordinary players from automatically grading above a
   * star while still giving useful depth some credit. */
  packageValue(players) {
    const values = this.packagePlayers(players).map(player => this.valuePercentiles.get(player) ?? 0.5)
      .sort((a, b) => b - a);
    if (!values.length) return 0;
    if (values.length === 1) return values[0];
    return Math.max(values[0], values[0] + 0.45 * values[1] - 0.12);
  }

  packageCategoryValue(players, category) {
    const values = this.packagePlayers(players).map(player => this.z(player, category)).sort((a, b) => b - a);
    if (!values.length) return 0;
    return values[0] + (values[1] || 0) * 0.45;
  }

  fitGain(incoming, outgoing, needs) {
    const receives = this.packagePlayers(incoming), sends = this.packagePlayers(outgoing);
    const total = needs.reduce((sum, need) => sum + need.weight, 0) || 1;
    return needs.reduce((sum, need) => sum + need.weight
      * (this.packageCategoryValue(receives, need.category)
        - this.packageCategoryValue(sends, need.category)), 0) / total;
  }

  fitCategories(incoming, outgoing, needs) {
    const receives = this.packagePlayers(incoming), sends = this.packagePlayers(outgoing);
    return needs.map(need => ({ ...need, gain: this.packageCategoryValue(receives, need.category)
      - this.packageCategoryValue(sends, need.category) }))
      .filter(x => x.gain > 0.12).sort((a, b) => b.weight * b.gain - a.weight * a.gain).slice(0, 3);
  }

  playerPairs(players) {
    const pairs = [];
    for (let a = 0; a < players.length; a++) for (let b = a + 1; b < players.length; b++) {
      pairs.push([players[a], players[b]]);
    }
    return pairs;
  }

  tradeChoice(partner, receives, sends, ownNeeds, partnerNeeds) {
    const uneven = receives.length !== sends.length;
    if (uneven) {
      const single = receives.length === 1 ? receives[0] : sends[0];
      const pair = receives.length === 2 ? receives : sends;
      const singleValue = this.valuePercentiles.get(single) ?? 0;
      const pairValues = pair.map(player => this.valuePercentiles.get(player) ?? 0).sort((a, b) => b - a);
      // A consolidation trade only makes sense when the one-player side supplies the best player.
      // Require a real rank premium and two useful return pieces, not a nominal throw-in.
      if (pairValues[0] >= singleValue - 0.03 || pairValues[1] <= 0.27) return null;
    }
    const valueGap = Math.abs(this.packageValue(receives) - this.packageValue(sends));
    if (valueGap > (uneven ? 0.1 : 0.07)) return null;
    const ownGain = this.fitGain(receives, sends, ownNeeds);
    const partnerGain = this.fitGain(sends, receives, partnerNeeds);
    if (ownGain <= 0.05 || partnerGain < -0.2) return null;
    const categories = this.fitCategories(receives, sends, ownNeeds);
    if (!categories.length) return null;
    return {
      receives, sends, receive: receives[0], send: sends[0], partner,
      format: uneven ? "1-for-2" : "1-for-1", categories,
      partnerCategories: this.fitCategories(sends, receives, partnerNeeds),
      ownGain, partnerGain, valueGap,
      score: ownGain + 0.55 * partnerGain - 1.5 * valueGap,
    };
  }

  recommendTrades(team, limit = 6) {
    const ownNeeds = this.seasonNeeds(team), ownRoster = this.roster(team);
    if (!ownNeeds.length || !ownRoster.length) return [];
    const eligible = player => this.number(player, "MIN") >= 10 && !GmRecommendations.UNAVAILABLE.has(player.status);
    const outgoing = ownRoster.filter(eligible);
    const choices = [];
    for (const partner of this.teamNames()) {
      if (partner === team) continue;
      const partnerNeeds = this.seasonNeeds(partner);
      const partnerPlayers = this.roster(partner).filter(eligible);
      const add = (receives, sends) => {
        const choice = this.tradeChoice(partner, receives, sends, ownNeeds, partnerNeeds);
        if (choice) choices.push(choice);
      };
      for (const receive of partnerPlayers) for (const send of outgoing) add([receive], [send]);
      for (const receive of partnerPlayers) for (const sends of this.playerPairs(outgoing)) add([receive], sends);
      for (const receives of this.playerPairs(partnerPlayers)) for (const send of outgoing) add(receives, [send]);
    }
    choices.sort((a, b) => b.score - a.score);
    const result = [];
    // Each format is its own menu of alternatives. Keep variety within that menu without letting
    // a 1-for-1 idea consume the player/partner slots needed to show fair package ideas.
    const states = new Map(["1-for-1", "1-for-2"].map(format => [format,
      { receives: new Set(), partners: new Map(), sends: new Map() }]));
    const take = choice => {
      if (!choice) return false;
      const { receives, partners, sends } = states.get(choice.format);
      if (choice.receives.some(player => receives.has(player.name))
        || (partners.get(choice.partner) || 0) >= 2
        || choice.sends.some(player => (sends.get(player.name) || 0) >= 2)) return false;
      choice.receives.forEach(player => receives.add(player.name));
      partners.set(choice.partner, (partners.get(choice.partner) || 0) + 1);
      choice.sends.forEach(player => sends.set(player.name, (sends.get(player.name) || 0) + 1));
      result.push(choice);
      return true;
    };
    // Present an even menu when both formats have enough fair candidates. Recommendations are
    // alternatives, so the final fill may use either format if one side cannot meet its quota.
    const targetPerFormat = Math.floor(limit / 2);
    for (const format of ["1-for-1", "1-for-2"]) {
      for (const choice of choices) {
        if (result.filter(item => item.format === format).length >= targetPerFormat) break;
        if (choice.format === format) take(choice);
      }
    }
    for (const choice of choices) {
      if (result.length === limit) break;
      if (!result.includes(choice)) take(choice);
    }
    return result.sort((a, b) => b.score - a.score);
  }
}
