/** The NBA season's games (league.json "nba_games") grouped into the fantasy weeks ("fantasy_weeks"). */
export class NbaSchedule {
  static ZONE = "America/New_York";  // the league's days are New York days

  /** "2026-11-30": the date in New York. */
  static nyDate(d) { return d.toLocaleDateString("en-CA", { timeZone: NbaSchedule.ZONE }); }

  /** "2026-11-30" plus n days. */
  static addDays(day, n) {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }

  // league.json uses espn_api's team codes (as on the rosters); ESPN's logo files use other names for some.
  static LOGO_NAMES = { GSW: "gs", NOP: "no", NYK: "ny", PHL: "phi", PHO: "phx", SAS: "sa", UTA: "utah", WAS: "wsh" };

  /** A team's logo on ESPN's image server ("WAS" → wsh.png). */
  static logo(team) {
    return `https://a.espncdn.com/i/teamlogos/nba/500/${NbaSchedule.LOGO_NAMES[team] || team.toLowerCase()}.png`;
  }

  /** data: league.json. Games: [{ start (UTC), away, home, tbd }]; weeks: [{ number, start, end }]. */
  constructor(data) {
    this.games = (data.nba_games || []).map(g => ({ ...g, day: NbaSchedule.nyDate(new Date(g.start)) }));
    this.weeks = data.fantasy_weeks || [];
    this.teams = [...new Set(this.games.flatMap(g => [g.away, g.home]))].sort();
    this.byDay = new Map();  // not Map.groupBy: phones before iOS 17.4 don't have it
    for (const g of this.games) {
      if (!this.byDay.has(g.day)) this.byDay.set(g.day, []);
      this.byDay.get(g.day).push(g);
    }
  }

  get available() { return this.games.length > 0 && this.weeks.length > 0; }

  /** The week with today in it; before the season the first week, after it the last. */
  currentWeekIndex(today = NbaSchedule.nyDate(new Date())) {
    const i = this.weeks.findIndex(w => today <= w.end);
    return i === -1 ? this.weeks.length - 1 : i;
  }

  /** The week's days, "2026-11-30" … "2026-12-06" (the first week may start mid-week). */
  days(week) {
    const out = [];
    for (let d = week.start; d <= week.end; d = NbaSchedule.addDays(d, 1)) out.push(d);
    return out;
  }

  gamesOn(day) { return this.byDay.get(day) || []; }

  /** A team's game on a day as { opp, home, game }, or undefined. */
  teamOn(team, day) {
    const g = this.gamesOn(day).find(x => x.away === team || x.home === team);
    return g && { opp: g.home === team ? g.away : g.home, home: g.home === team, game: g };
  }

  /** How many games a team plays in a week, counting only days from `from` on when given. */
  count(team, week, from = "") {
    return this.days(week).filter(d => d >= from && this.teamOn(team, d)).length;
  }
}
