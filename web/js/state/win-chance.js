/** Each team's chance to win its matchup in the week in progress (league.json "win_chance"):
 *  { week, simulations, teams: { team: { win: 0.62, categories: { "FG%": 0.71, ... },
 *    projected: { "FG%": 0.481, ... } } } }.
 *  The update works it out: the score so far plus the rest of the week played out many times. */
export class WinChance {
  /** league: League. */
  constructor(league) {
    this.data = league.data.win_chance || {};
  }

  /** Whether there are chances for this week (only the week in progress has them). */
  covers(week) { return !!week && !week.final && this.data.week === week.number && !!this.data.teams; }

  /** { win, categories, projected } for a team, or undefined. */
  of(team) { return this.data.teams?.[team]; }

  get simulations() { return this.data.simulations || 0; }

  /** 0.623 → "62%"; above 0 or below 1 never shows as 0% or 100%. */
  static percent(p) {
    if (p == null) return "–";
    const n = Math.round(p * 100);
    return (n === 0 && p > 0 ? "<1" : n === 100 && p < 1 ? ">99" : String(n)) + "%";
  }
}
