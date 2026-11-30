import { SortableTable } from "../components/sortable-table.js";
import { Widgets } from "../components/widgets.js";
import { Page } from "./page.js";
import { NbaSchedule } from "../state/nba-schedule.js";
import { Dom } from "../util/dom.js";

const el = Dom.el;

/** #/schedule/<n>: the NBA games in each fantasy week (Monday to Sunday), as matchup cards by day,
 *  as a table of each NBA team's games, or as every team's game count for every week. */
export class SchedulePage extends Page {
  get title() { return "Schedule"; }

  constructor(param) {
    super(param);
    this.schedule = new NbaSchedule(this.league.data);
    this.today = NbaSchedule.nyDate(new Date());
    const weeks = this.schedule.weeks;
    const found = weeks.findIndex(w => String(w.number) === String(param));
    this.index = found === -1 ? this.schedule.currentWeekIndex(this.today) : found;
  }

  get week() { return this.schedule.weeks[this.index]; }
  get days() { return this.schedule.days(this.week); }

  static go(week) { if (week) location.hash = "#/schedule/" + week.number; }

  /** "Mon", "Nov 30" for "2026-11-30". */
  static dayName(day, opts) {
    return new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
  }

  static range(week) {
    const f = d => SchedulePage.dayName(d, { month: "short", day: "numeric" });
    return `${f(week.start)} – ${f(week.end)}`;
  }

  static time(game) {
    return game.tbd ? "TBD" : new Date(game.start).toLocaleTimeString("en-US",
      { timeZone: NbaSchedule.ZONE, hour: "numeric", minute: "2-digit" });
  }

  /** Cell classes that color a game count: each number has its own color everywhere (0 gray,
   *  1 red, 2 orange, 3 yellow, 4 green, 5+ teal; see .games-tint in style.css). */
  static gamesTint(n) { return `tint games-tint g${Math.min(n, 5)}`; }

  static logo(team, size = "") {
    return el("img", { class: "nba-logo" + (size ? " " + size : ""), src: NbaSchedule.logo(team), alt: "",
      loading: "lazy", width: 24, height: 24 });
  }

  /** ‹ Week n › and its dates. The Season view shows every week, so it has no picker. */
  picker() {
    const weeks = this.schedule.weeks.map(w => ({ ...w, final: true }));  // no "live" marker
    return el("div", { class: "controls" },
      Widgets.weekPicker(weeks, this.index, i => SchedulePage.go(this.schedule.weeks[i])),
      el("span", { class: "week-dates" }, SchedulePage.range(this.week)));
  }

  viewToggle(redraw) {
    return Widgets.segmented("Schedule view", [["games", "Games"], ["table", "Table"], ["season", "Season"]],
      this.prefs.scheduleView, v => { this.prefs.setScheduleView(v); redraw(); });
  }

  analyzeToggle(redraw) {
    return el("div", { class: "labeled-toggle" },
      el("span", { class: "toggle-label" }, "Analyze"),
      Widgets.segmented("Analyze mode: sort the table by any column", [["off", "Off"], ["on", "On"]],
        this.prefs.scheduleAnalyze, v => { this.prefs.setScheduleAnalyze(v); redraw(); }));
  }

  // ---- Games: one column per day, one card per game ----

  gameCard(g) {
    const side = team => el("div", { class: "game-team" }, SchedulePage.logo(team), el("span", {}, team));
    return el("div", { class: "game-card", title: `${g.away} at ${g.home}, ${SchedulePage.time(g)} ET` },
      side(g.away), el("div", { class: "game-at" }, "@"), side(g.home),
      el("div", { class: "game-time" }, SchedulePage.time(g)));
  }

  gamesView() {
    return el("div", { class: "schedule-days" }, this.days.map(day => {
      const games = this.schedule.gamesOn(day);
      const cls = "schedule-day" + (day === this.today ? " today" : day < this.today ? " past" : "");
      return el("section", { class: cls },
        el("header", {},
          el("span", { class: "dow" }, day === this.today ? "Today" : SchedulePage.dayName(day, { weekday: "short" })),
          el("span", { class: "date" }, SchedulePage.dayName(day, { month: "short", day: "numeric" })),
          el("span", { class: "count" }, `${games.length} game${games.length === 1 ? "" : "s"}`)),
        games.length ? games.map(g => this.gameCard(g)) : el("p", { class: "no-games" }, "No games"));
    }));
  }

  // ---- Table: one row per NBA team, one column per day ----

  teamCell(team) {
    return el("span", { class: "nba-team-cell" }, SchedulePage.logo(team), team);
  }

  tableView() {
    const s = this.schedule, week = this.week, analyze = this.prefs.scheduleAnalyze === "on";
    const counts = s.teams.map(t => s.count(t, week));
    const live = this.today >= week.start && this.today <= week.end;
    const left = s.teams.map(t => s.count(t, week, this.today));
    const tint = n => SchedulePage.gamesTint(n);  // colored in both modes; Analyze only adds sorting
    const idx = t => s.teams.indexOf(t);
    const columns = [
      { key: "team", label: "Team", cls: "name", dir: "asc", sortable: analyze, value: t => t, cell: t => this.teamCell(t) },
      ...this.days.map(day => ({
        key: day, label: SchedulePage.dayName(day, { weekday: "short" }), group: SchedulePage.range(week),
        sortable: analyze, cls: "day" + (day === this.today ? " today" : ""), dir: "desc",
        title: SchedulePage.dayName(day, { weekday: "long", month: "short", day: "numeric" }),
        value: t => (s.teamOn(t, day) ? 1 : 0),
        cell: t => {
          const g = s.teamOn(t, day);
          return g ? el("span", { class: "opp" }, (g.home ? "" : "@") + g.opp) : el("span", { class: "none" }, "–");
        },
        cellTitle: t => { const g = s.teamOn(t, day); return g ? `${g.home ? "vs" : "at"} ${g.opp}, ${SchedulePage.time(g.game)} ET` : "No game"; },
      })),
      { key: "games", label: "Games", group: "Week", cls: "strong", dir: "desc", sortable: analyze,
        value: t => counts[idx(t)], cellClass: t => tint(counts[idx(t)]) },
      live ? { key: "left", label: "Left", group: "Week", dir: "desc", sortable: analyze, title: "Games from today on",
        value: t => left[idx(t)], cellClass: t => tint(left[idx(t)]) } : null,
    ].filter(Boolean);
    if (!analyze) SortableTable.resetSort("schedule");
    return new SortableTable(columns, { id: "schedule", rows: s.teams, defaultSort: null, stickyName: true }).render();
  }

  // ---- Season: one row per NBA team, one column per fantasy week ----

  seasonView() {
    const s = this.schedule, weeks = s.weeks;
    const counts = new Map(s.teams.map(t => [t, weeks.map(w => s.count(t, w))]));
    const current = s.currentWeekIndex(this.today);
    const columns = [
      { key: "team", label: "Team", cls: "name", dir: "asc", value: t => t, cell: t => this.teamCell(t) },
      ...weeks.map((w, i) => {
        return {
          key: "w" + w.number, label: String(w.number), group: "Games per week", dir: "desc",
          cls: "week" + (i === current ? " current" : i < current ? " past" : ""),
          title: `Week ${w.number}: ${SchedulePage.range(w)}`,
          value: t => counts.get(t)[i], cellClass: t => SchedulePage.gamesTint(counts.get(t)[i]),
        };
      }),
      { key: "total", label: "Total", group: "Season", cls: "strong", dir: "desc",
        value: t => counts.get(t).reduce((a, b) => a + b, 0), cell: t => String(counts.get(t).reduce((a, b) => a + b, 0)) },
    ];
    return new SortableTable(columns, { id: "schedule-season", rows: s.teams, defaultSort: null, stickyName: true }).render();
  }

  render() {
    if (!this.schedule.available) {
      return [Page.head("Schedule", null), el("p", { class: "state" }, "No NBA schedule in this data yet.")];
    }
    const box = el("div", { class: "schedule" });
    const draw = () => {
      const view = this.prefs.scheduleView;
      const notes = {
        games: "Every NBA game this fantasy week, with tip-off times in New York time.",
        table: "Each NBA team's opponent by day (@ = away) and its games this week; each number of games has its own color."
          + (this.prefs.scheduleAnalyze === "on" ? " Click a column to sort." : " Turn on Analyze to sort."),
        season: "How many games each NBA team plays in every fantasy week. Click a week to sort; each number of games has its own color.",
      };
      box.replaceChildren(
        el("div", { class: "controls schedule-controls" },
          this.viewToggle(draw),
          el("span", { class: "current-week" }, "Current week: ",
            el("strong", {}, String(this.schedule.weeks[this.schedule.currentWeekIndex(this.today)].number))),
          view !== "season" ? this.picker() : null,
          view === "table" ? this.analyzeToggle(draw) : null),
        el("p", { class: "table-note" }, notes[view]),
        view === "games" ? this.gamesView() : view === "table" ? this.tableView() : this.seasonView());
    };
    draw();
    return [Page.head("Schedule", "NBA games in each fantasy week, Monday to Sunday."), box];
  }
}
