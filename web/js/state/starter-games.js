import { NbaSchedule } from "./nba-schedule.js";

/** How many NBA games a team's starters (everyone not on the Bench or IR) get in the week in
 *  progress, using the lineup as it is now: the games they actually played before today (a
 *  scheduled game they sat out doesn't count), plus their games still scheduled from today on. */
export class StarterGames {
  static NOT_STARTING = ["Bench", "IR"];

  /** league: League; today: "2026-12-03" in New York. */
  constructor(league, today = NbaSchedule.nyDate(new Date())) {
    this.league = league;
    this.today = today;
    this.schedule = new NbaSchedule(league.data);
    const live = league.liveWeek;
    this.week = this.schedule.weeks.find(w => live && w.number === live.number)
      ?? this.schedule.weeks[this.schedule.currentWeekIndex(today)];
  }

  /** { played, left, total } for a team this week, or null without a schedule. played: games the
   *  starters played (ESPN's box scores, league.json rosters' "weeks"); left: their scheduled games
   *  from today on. */
  count(team) {
    if (!this.schedule.available || !this.week) return null;
    const starters = this.league.roster(team).filter(p => !StarterGames.NOT_STARTING.includes(p.slot));
    const played = starters.reduce((sum, p) => sum + (p.weeks?.[this.week.number]?.games ?? 0), 0);
    const left = starters.reduce((sum, p) => sum + this.schedule.count(p.nba_team, this.week, this.today), 0);
    return { played, left, total: played + left };
  }
}
