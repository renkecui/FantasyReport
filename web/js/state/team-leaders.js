/** Finds team leaders from the player stats ESPN credited to that team in each matchup week. */
export class TeamLeaders {
  static CATEGORIES = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TO"];

  constructor(weeks) {
    this.weeks = weeks;
  }

  /** Build the same leader view from every team's credited players in each league week. */
  static forLeague(weeks) {
    return new TeamLeaders(weeks.map(week => ({
      number: week.number,
      players: Object.values(week.players || {}).flat(),
    })));
  }

  /** Counting-stat leaders across every available week, including the live week so far. */
  season() {
    return this.#leaders(this.#aggregate(this.weeks.flatMap(week => week.players || [])));
  }

  /** Leaders for one fantasy week. */
  week(number) {
    const players = this.weeks.find(week => week.number === number)?.players || [];
    return this.#leaders(this.#aggregate(players));
  }

  /** Sum duplicate player entries, including a player credited to two teams in the same week. */
  #aggregate(entries) {
    const players = new Map();
    for (const player of entries) {
      const key = player.id ? `id:${player.id}` : `name:${player.name}`;
      const total = players.get(key) || { name: player.name, games: 0, totals: {} };
      total.games += Number(player.games) || 0;
      for (const [stat, raw] of Object.entries(player.totals || {})) {
        const value = Number(raw);
        if (Number.isFinite(value)) total.totals[stat] = (total.totals[stat] || 0) + value;
      }
      players.set(key, total);
    }
    return [...players.values()];
  }

  #leaders(players) {
    const rows = players.map(player => ({ player, stats: this.#stats(player) }))
      .filter(row => row.stats);
    return TeamLeaders.CATEGORIES.map(category => {
      const candidates = rows.map(row => ({ name: row.player.name, value: row.stats[category] }))
        .filter(row => row.value != null && Number.isFinite(row.value));
      if (!candidates.length) return { category, names: [], value: null };
      const values = candidates.map(row => row.value);
      const value = Math.max(...values);
      const tied = candidate => Math.abs(candidate.value - value) < 1e-9;
      return { category, names: candidates.filter(tied).map(row => row.name), value };
    });
  }

  /** Category totals for one team-player week (or an aggregated season player). */
  #stats(player) {
    if (!player.games) return null;
    const sums = player.totals || {};
    return Object.fromEntries(TeamLeaders.CATEGORIES.map(category => [category, Number(sums[category]) || 0]));
  }
}
