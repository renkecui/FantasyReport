import { WinChance } from "./win-chance.js";

/** Live forecasts or the final results of one selected fantasy week. */
export class WeekProjection {
  constructor(league, number) {
    this.league = league;
    this.week = league.weeks.find(w => String(w.number) === String(number))
      || league.liveWeek || league.weeks.at(-1);
    this.live = new WinChance(league);
    this.results = new Map();
    if (this.week?.final) {
      for (const row of this.week.rows) {
        const opponent = this.week.rows.find(r => r.team === row.opponent && r.opponent === row.team);
        const categories = {};
        for (const cat of league.categories) {
          const a = row.stats?.[cat], b = opponent?.stats?.[cat];
          if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
          categories[cat] = a === b ? 0.5 : (league.lowerIsBetter.includes(cat) ? a < b : a > b) ? 1 : 0;
        }
        this.results.set(row.team, {
          // ESPN's result includes the league tiebreaker when the category score is tied.
          win: { W: 1, L: 0, T: 0.5 }[row.result],
          categories, projected: row.stats,
        });
      }
    }
  }

  get available() { return !!this.week && (this.week.final || this.live.covers(this.week)); }

  of(team) {
    return this.week?.final ? this.results.get(team) : this.available ? this.live.of(team) : undefined;
  }

  /** Weekly averages using only completed matchups before the selected week, excluding byes.
   *  FG%/FT% average the weekly percentages, matching the site's season averages. */
  average(team) {
    if (!this.week) return {};
    const rows = this.league.weeks.filter(w => w.final && w.number < this.week.number)
      .flatMap(w => w.rows.filter(r => r.team === team));
    return Object.fromEntries(this.league.categories.flatMap(cat => {
      const values = rows.map(r => r.stats?.[cat]).filter(Number.isFinite);
      return values.length ? [[cat, values.reduce((sum, value) => sum + value, 0) / values.length]] : [];
    }));
  }
}
