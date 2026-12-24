/** Finds team leaders from the player stats ESPN credited to that team in each matchup week. */
export class TeamLeaders {
  static PERCENT_PARTS = { "FG%": ["FGM", "FGA"], "FT%": ["FTM", "FTA"] };
  static SEASON_CATEGORIES = ["3PM", "REB", "AST", "STL", "BLK", "PTS"];

  constructor(weeks, categories, lowerIsBetter = []) {
    this.weeks = weeks;
    this.categories = categories;
    this.lowerIsBetter = new Set(lowerIsBetter);
  }

  /** Counting-stat leaders across every available week, including the live week so far. */
  season() {
    const players = new Map();
    for (const week of this.weeks) {
      for (const player of week.players || []) {
        const key = player.id ? `id:${player.id}` : `name:${player.name}`;
        const total = players.get(key) || { name: player.name, games: 0, totals: {} };
        total.games += Number(player.games) || 0;
        for (const [stat, raw] of Object.entries(player.totals || {})) {
          const value = Number(raw);
          if (Number.isFinite(value)) total.totals[stat] = (total.totals[stat] || 0) + value;
        }
        players.set(key, total);
      }
    }
    return this.#leaders([...players.values()], TeamLeaders.SEASON_CATEGORIES);
  }

  /** Leaders for one fantasy week. */
  week(number) {
    return this.#leaders(this.weeks.find(week => week.number === number)?.players || [], this.categories);
  }

  #leaders(players, categories) {
    const rows = players.map(player => ({ player, stats: this.#stats(player, categories) }))
      .filter(row => row.stats);
    return categories.map(category => {
      const candidates = rows.map(row => ({ name: row.player.name, value: row.stats[category] }))
        .filter(row => row.value != null && Number.isFinite(row.value));
      if (!candidates.length) return { category, names: [], value: null };
      const values = candidates.map(row => row.value);
      const value = this.lowerIsBetter.has(category) ? Math.min(...values) : Math.max(...values);
      const tied = candidate => Math.abs(candidate.value - value) < 1e-9;
      return { category, names: candidates.filter(tied).map(row => row.name), value };
    });
  }

  /** Category totals for one team-player week (or an aggregated season player). */
  #stats(player, categories) {
    if (!player.games) return null;
    const sums = player.totals || {};
    return Object.fromEntries(categories.map(category => {
      const parts = TeamLeaders.PERCENT_PARTS[category];
      if (!parts) return [category, Number(sums[category]) || 0];
      const [made, attempted] = parts;
      return [category, Number(sums[attempted]) > 0 ? (Number(sums[made]) || 0) / Number(sums[attempted]) : null];
    }));
  }
}
