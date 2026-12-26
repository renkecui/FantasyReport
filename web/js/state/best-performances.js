import { TeamLeaders } from "./team-leaders.js";

/** Single-game counting-stat records from the performances ESPN credited to fantasy teams. */
export class BestPerformances {
  static CATEGORIES = TeamLeaders.CATEGORIES;

  constructor(weeks) {
    this.weeks = weeks;
  }

  /** Preserve the fantasy team that received each performance while combining the league. */
  static forLeague(weeks) {
    return new BestPerformances(weeks.map(week => ({
      number: week.number,
      players: Object.entries(week.players || {}).flatMap(([team, players]) =>
        players.map(player => ({ ...player, fantasyTeam: team }))),
    })));
  }

  season() { return this.#best(this.weeks); }

  week(number) { return this.#best(this.weeks.filter(week => week.number === number)); }

  #best(weeks) {
    const performances = weeks.flatMap(week => (week.players || []).flatMap(player =>
      (player.performances || []).map(game => ({
        id: player.id,
        name: player.name,
        team: player.fantasyTeam || null,
        week: week.number,
        period: game.period,
        stats: game.stats || {},
      }))));
    return BestPerformances.CATEGORIES.map(category => {
      const candidates = performances.map(performance => ({
        ...performance, value: Number(performance.stats[category]),
      })).filter(performance => Number.isFinite(performance.value));
      if (!candidates.length) return { category, entries: [], value: null };
      const value = Math.max(...candidates.map(performance => performance.value));
      const seen = new Set();
      const entries = candidates.filter(performance => Math.abs(performance.value - value) < 1e-9)
        .filter(performance => {
          // One player can tie a record more than once in the same fantasy week. Without a
          // calendar-date label those entries are visually identical, so list that player once.
          const key = `${performance.id || performance.name}|${performance.team || ""}|${performance.week}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      return { category, entries, value };
    });
  }
}
