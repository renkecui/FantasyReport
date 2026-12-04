import { NbaSchedule } from "./nba-schedule.js";

/** How many NBA games a team's starters get in the week in progress: the games played in a starting
 *  slot so far (league.json "starter_games": each finished day's lineup, so a player dropped since
 *  still counts for the days he started, and a game on the Bench or IR doesn't), plus the games the
 *  current starters still have scheduled. Older league.json files without "starter_games" fall
 *  back to the current starters' games played this week. */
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

  /** { played, left, total, byDay } for a team this week, or null without a schedule. played: games
   *  in a starting slot on finished days; left: the current starters' scheduled games from the
   *  first day not counted yet (normally today) on. byDay is false for older files (estimated). */
  count(team) {
    if (!this.schedule.available || !this.week) return null;
    const starters = this.league.roster(team).filter(p => !StarterGames.NOT_STARTING.includes(p.slot));
    const sg = this.league.data.starter_games;
    let played, from = this.today;
    const byDay = !!(sg && sg.week === this.week.number && sg.days);
    if (byDay) {
      const days = Object.keys(sg.days).sort();
      played = days.reduce((sum, d) => sum + (sg.days[d][team] ?? 0), 0);
      // Normally the last counted day is yesterday. Just after midnight ESPN may not have closed
      // yesterday yet: its games then count with the games left.
      if (days.length) from = [this.today, NbaSchedule.addDays(days[days.length - 1], 1)].sort()[0];
    } else {
      played = starters.reduce((sum, p) => sum + (p.weeks?.[this.week.number]?.games ?? 0), 0);
    }
    const left = starters.reduce((sum, p) => sum + this.schedule.count(p.nba_team, this.week, from), 0);
    return { played, left, total: played + left, byDay };
  }
}
