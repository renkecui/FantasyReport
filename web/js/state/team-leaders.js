/** Finds a current roster's category leaders from ESPN's per-player weekly totals. */
export class TeamLeaders {
  static PERCENT_PARTS = { "FG%": ["FGM", "FGA"], "FT%": ["FTM", "FTA"] };

  constructor(players, weeks, categories, lowerIsBetter = []) {
    this.players = players;
    this.weeks = weeks.map(w => w.number);
    this.categories = categories;
    this.lowerIsBetter = new Set(lowerIsBetter);
  }

  /** Leaders across every available fantasy week, including the live week so far. */
  season() { return this.#leaders(this.weeks); }

  /** Leaders for one fantasy week. */
  week(number) { return this.#leaders([number]); }

  #leaders(weeks) {
    const rows = this.players.map(player => ({ player, stats: this.#stats(player, weeks) }))
      .filter(row => row.stats);
    return this.categories.map(category => {
      const candidates = rows.map(row => ({ name: row.player.name, value: row.stats[category] }))
        .filter(row => row.value != null && Number.isFinite(row.value));
      if (!candidates.length) return { category, names: [], value: null };
      const values = candidates.map(row => row.value);
      const value = this.lowerIsBetter.has(category) ? Math.min(...values) : Math.max(...values);
      const tied = candidate => Math.abs(candidate.value - value) < 1e-9;
      return { category, names: candidates.filter(tied).map(row => row.name), value };
    });
  }

  /** Category totals for one player over `weeks`; null when the player had no games. */
  #stats(player, weeks) {
    let games = 0;
    const sums = {};
    for (const number of weeks) {
      const week = player.weeks?.[number];
      if (!week || !week.games) continue;
      games += week.games;
      for (const [key, raw] of Object.entries(week.totals || {})) {
        const value = Number(raw);
        if (Number.isFinite(value)) sums[key] = (sums[key] || 0) + value;
      }
    }
    if (!games) return null;
    return Object.fromEntries(this.categories.map(category => {
      const parts = TeamLeaders.PERCENT_PARTS[category];
      if (!parts) return [category, sums[category] ?? 0];
      const [made, attempted] = parts;
      return [category, sums[attempted] > 0 ? (sums[made] || 0) / sums[attempted] : null];
    }));
  }
}
