import { BestPerformanceCards } from "../components/best-performances.js";
import { SortableTable } from "../components/sortable-table.js";
import { StatLeaders } from "../components/stat-leaders.js";
import { Widgets } from "../components/widgets.js";
import { Page } from "./page.js";
import { BestPerformances } from "../state/best-performances.js";
import { NbaSchedule } from "../state/nba-schedule.js";
import { Session } from "../state/session.js";
import { StarterGames } from "../state/starter-games.js";
import { TeamLeaders } from "../state/team-leaders.js";
import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { RankColor } from "../util/rank-color.js";

const el = Dom.el;

/** #/team/<name>: one team's roster with player stats, and its week-by-week results. */
export class TeamPage extends Page {
  get title() { return "Teams"; }

  /** previous: the TeamPage this one replaces when the same address is redrawn, else null. */
  constructor(param, previous = null) {
    super(param);
    const names = this.league.teamNames;
    const session = Session.instance();
    this.name = names.includes(param) ? param : (session.loggedIn && names.includes(session.team) ? session.team : names[0]);
    this.row = this.league.seasonRow(this.name);
    this.players = this.league.roster(this.name);
    this.n = this.league.season.length;
    this.weeks = this.league.weeks;
    // The leaders, best performances and weekly player stats open on the latest week.
    this.performanceWeekIndex = this.leaderWeekIndex = this.weekIndex = this.weeks.length - 1;
    if (previous?.name === this.name) {  // new data arrived: keep the weeks and sorts picked here
      this.leaderWeekIndex = this.sameWeek(previous, previous.leaderWeekIndex);
      this.performanceWeekIndex = this.sameWeek(previous,
        previous.performanceWeekIndex ?? previous.leaderWeekIndex);
      this.weekIndex = this.sameWeek(previous, previous.weekIndex);
      return;
    }
    SortableTable.resetSort("roster");   // each team opens in lineup order
    SortableTable.resetSort("history");
  }

  /** Where the week picked on `previous` is now; the latest week stays the latest. */
  sameWeek(previous, index) {
    const latest = this.weeks.length - 1;
    if (index >= previous.weeks.length - 1) return latest;
    const i = this.weeks.findIndex(w => w.number === previous.weeks[index].number);
    return i === -1 ? latest : i;
  }

  picker() {
    return el("nav", { class: "team-picker", "aria-label": "Teams" }, this.league.teamNames.map(t =>
      el("a", { href: Widgets.teamHref(t), "aria-current": t === this.name ? "page" : null, style: Widgets.teamStyle(t) },
        t + (Session.instance().isMine(t) ? " (you)" : ""))));
  }

  summary() {
    const r = this.row;
    if (!r) return null;
    const tile = (label, value) => el("div", { class: "stat-tile" },
      el("div", { class: "label" }, label), el("div", { class: "value" }, value));
    return el("div", { class: "team-summary" },
      tile("Record", r.record),
      tile("Standing", `${this.league.place(r)} of ${this.n}`),
      tile("Category record", Format.score(r)),
      tile("Avg league rank", Format.two(r.avg_rank)),
      tile("Injured / out", String(this.players.filter(p => p.status).length)),
      this.starterGamesTile(tile));
  }

  /** Active-slot starter games used this week / the whole week's saved active-slot schedule. */
  starterGamesTile(tile) {
    const sg = new StarterGames(this.league);
    const c = sg.count(this.name);
    if (!c) return null;
    const t = tile("Starter games", `${c.played} / ${c.total}`);
    const saved = sg.scheduledTotal(this.name) != null;
    t.title = c.byDay
      ? `Week ${sg.week.number}: ${c.played} starter games used (the player's NBA game began while `
        + `saved in an active ESPN slot; OUT/DNP and players dropped since count, but Bench and IR don't) / `
        + (saved
          ? `${c.total} games scheduled in the starting lineups currently saved on ESPN for the whole week.`
          : `that plus ${c.left} games left, estimated from the current players who can fill the starting slots.`)
      : `Week ${sg.week.number}: games the current starters (not Bench or IR) played / that total plus `
        + `${c.left} games left (the most the roster, IR left out, can start on each day to come). A game a starter sat out doesn't count.`;
    return t;
  }

  rankChips() {
    const r = this.row;
    if (!r) return null;
    return el("div", { class: "rank-chips", "aria-label": "League rank per category" },
      this.league.categories.map(c => el("div", {
        class: "rank-chip tint", style: { "--h": RankColor.hue(RankColor.ofRank(r.ranks[c], this.n)) },
        title: `${c}: ${Format.category(c, r.stats[c])} (rank ${r.ranks[c]} of ${this.n})`,
      }, el("span", { class: "cat" }, c), el("span", { class: "rk" }, "#" + r.ranks[c]))));
  }

  static POSITIONS = ["PG", "SG", "SF", "PF", "C"];

  /** {PG: [players], ...}: who on a roster can play each position, leaving out IR. A player with
   *  two positions (e.g. "PG, SG") counts in both. */
  static byPosition(players) {
    const active = players.filter(p => p.slot !== "IR");
    return Object.fromEntries(TeamPage.POSITIONS.map(pos =>
      [pos, active.filter(p => (p.positions || "").split(", ").includes(pos))]));
  }

  /** How many players can play each position, with the league average under each count. */
  positionCounts() {
    if (!this.players.length) return null;
    const mine = TeamPage.byPosition(this.players);
    const all = this.league.teamNames.map(t => TeamPage.byPosition(this.league.roster(t)));
    return el("div", { class: "position-counts" },
      el("div", { class: "position-counts-label" }, "Players per position"),
      el("div", { class: "rank-chips", "aria-label": "Players per position" },
        TeamPage.POSITIONS.map(pos => {
          const avg = all.reduce((sum, team) => sum + team[pos].length, 0) / all.length;
          return el("div", { class: "rank-chip position-chip",
            title: `${pos}: ${mine[pos].map(p => p.name).join(", ") || "nobody"}` },
            el("span", { class: "cat" }, pos),
            el("span", { class: "rk" }, String(mine[pos].length)),
            el("span", { class: "avg" }, `avg ${Format.one(avg)}`));
        })));
  }

  /** Leaders from stats that counted for this team, with one selectable week shown at a time. */
  statLeaders() {
    if (!this.hasLeaderWeeks) return null;
    const weeks = this.league.weeks.map(week => ({
      number: week.number, players: this.league.teamPlayers(this.name, week),
    }));
    const leaders = new TeamLeaders(weeks);
    const box = el("section", { class: "stat-leaders" });
    const draw = () => {
      const week = this.league.weeks[this.leaderWeekIndex];
      Dom.keepFocus(box, () => box.replaceChildren(
        el("h3", { class: "section-title" }, "Stat leaders"),
        el("h4", { class: "leader-period-title" }, "Season totals"),
        StatLeaders.grid(leaders.season()),
        el("div", { class: "leader-period-head" },
          el("h4", { class: "leader-period-title" }, "Weekly leaders"),
          Widgets.weekPicker(this.league.weeks, this.leaderWeekIndex, i => {
            this.leaderWeekIndex = i;
            draw();
          })),
        StatLeaders.grid(leaders.week(week.number))));
    };
    draw();
    return box;
  }

  /** Whether league.json has historical team-player contributions for this team. */
  get hasLeaderWeeks() {
    return this.league.weeks.some(week => this.league.teamPlayers(this.name, week).length);
  }

  /** This team's best individual games for the season and one selectable fantasy week. */
  bestPerformances() {
    const weeks = this.league.weeks.map(week => ({
      number: week.number, players: this.league.teamPlayers(this.name, week),
    }));
    const performances = new BestPerformances(weeks);
    const season = performances.season();
    if (!season.some(result => result.entries.length)) return null;
    const box = el("details", { class: "best-performances team-performances" });
    const draw = () => {
      const week = this.league.weeks[this.performanceWeekIndex];
      Dom.keepFocus(box, () => box.replaceChildren(
        el("summary", { class: "performance-summary" },
          el("span", { class: "performance-heading" },
            el("span", { class: "performance-kicker" }, "Single-game records"),
            el("span", { class: "section-title" }, "Best performances")),
          el("span", { class: "performance-disclosure", "aria-hidden": "true" },
            el("span", { class: "performance-disclosure-label" }),
            el("span", { class: "performance-disclosure-caret" }))),
        el("h4", { class: "performance-period-title" }, "Season best"),
        BestPerformanceCards.grid(season, { showWeek: true }),
        el("div", { class: "performance-period-head" },
          el("h4", { class: "performance-period-title" }, "Week best"),
          Widgets.weekPicker(this.league.weeks, this.performanceWeekIndex, i => {
            this.performanceWeekIndex = i;
            draw();
          })),
        BestPerformanceCards.grid(performances.week(week.number))));
    };
    draw();
    return box;
  }

  /** Whether league.json has players' weekly games (older files don't). */
  get hasPlayerWeeks() {
    return this.league.weeks.length > 0 && this.players.some(p => p.weeks && Object.keys(p.weeks).length);
  }

  get weekly() { return this.hasPlayerWeeks && this.prefs.playerStats === "week"; }
  get week() { return this.league.weeks[this.weekIndex]; }

  /** A player's games in the shown week: { games, stats } (per game or totals), or null without a game. */
  weekOf(p) {
    const w = p.weeks?.[this.week.number];
    if (!w || !w.games) return null;
    if (this.prefs.playerWeekStats === "total") return { games: w.games, stats: w.totals };
    const stats = {};
    for (const [k, v] of Object.entries(w.totals)) stats[k] = Format.PCT.has(k) ? v : v / w.games;
    return { games: w.games, stats };
  }

  /** The stats shown for a player: season averages, or the week's (null when he didn't play). */
  statsOf(p) { return this.weekly ? this.weekOf(p)?.stats ?? null : p.stats; }

  /** Roster: every stat but MIN tinted best→worst within the team (TO: fewest is best). */
  rosterTable() {
    const players = this.players;
    if (!players.length) return el("p", { class: "state" }, "No roster data.");
    const weekly = this.weekly, totals = weekly && this.prefs.playerWeekStats === "total";
    const statGroup = totals ? "Totals" : "Per game";
    const stat = (key, group, { pct = false, tint = true, lowerBetter = false } = {}) => {
      const of = p => this.statsOf(p)?.[key] ?? null;
      const shown = players.map(of).filter(v => v != null);
      return {
        key, label: key, group, dir: lowerBetter ? "asc" : "desc",
        // players without a game that week sort last on the first click
        value: p => of(p) ?? (lowerBetter ? Infinity : -Infinity),
        cell: p => (pct ? Format.pct(of(p)) : totals ? Format.int(of(p)) : Format.one(of(p))),
        tint: tint ? p => (of(p) == null ? null : RankColor.within(of(p), shown, lowerBetter)) : null,
      };
    };
    const slotGroup = s => (s === "IR" ? 2 : s === "Bench" ? 1 : 0);
    const columns = [
      { key: "slot", label: "Slot", cls: "slot", resetsSort: true, title: "Back to slot order",
        cell: p => p.slot },
      { key: "name", label: "Player", cls: "name", group: "Player", sortable: false,
        cell: p => el("span", { class: "player-cell" },
          el("span", {}, p.name, p.status ? el("span", { class: "badge status" }, p.status) : null),
          this.todayGame(p)) },
      { key: "nba", label: "Team", cls: "nba-team", group: "Player", sortable: false, value: p => p.nba_team },
      { key: "pos", label: "Pos", cls: "pos", group: "Player", sortable: false, cell: p => p.positions || "–" },
      weekly ? { key: "gp", label: "GP", group: "Player", dir: "desc", title: "Games played that week",
        value: p => this.weekOf(p)?.games ?? 0, cell: p => String(this.weekOf(p)?.games ?? 0) } : null,
      stat("MIN", "Shooting", { tint: false }), stat("FGM", "Shooting"), stat("FGA", "Shooting"),
      stat("FG%", "Shooting", { pct: true }),
      stat("FTM", "Shooting"), stat("FTA", "Shooting"),
      stat("FT%", "Shooting", { pct: true }),
      stat("3PM", statGroup), stat("REB", statGroup), stat("AST", statGroup),
      stat("STL", statGroup), stat("BLK", statGroup),
      stat("TO", statGroup, { lowerBetter: true }), stat("PTS", statGroup),
    ].filter(Boolean);
    const firstIR = players.findIndex(p => p.slot === "IR");
    return new SortableTable(columns, {
      id: "roster", rows: players, defaultSort: null, stickyName: true,
      pinned: p => p.slot === "IR",  // IR players stay at the bottom, whatever the sort
      rowClass: (p, i, sorted) => [
        sorted ? (i === firstIR && i > 0 ? "divider" : null)
          : (i > 0 && slotGroup(p.slot) !== slotGroup(players[i - 1].slot) ? "divider" : null),
        weekly && !this.weekOf(p) ? "no-games" : null,
      ].filter(Boolean).join(" ") || null,
    }).render();
  }

  /** The Season / Weekly switch, and for a week its picker and Per game / Total switch. */
  rosterControls(redraw) {
    if (!this.hasPlayerWeeks) return null;
    const weeks = this.league.weeks;
    return el("div", { class: "controls roster-controls" },
      Widgets.playerStatsToggle(redraw),
      this.weekly ? Widgets.weekPicker(weeks, this.weekIndex, i => { this.weekIndex = i; redraw(); }) : null,
      this.weekly ? Widgets.playerWeekStatsToggle(redraw) : null);
  }

  /** The roster's switches and table, redrawn together when a switch changes. */
  roster() {
    const box = el("div", { class: "roster" });
    const draw = () => Dom.keepFocus(box, () => box.replaceChildren(
      this.rosterControls(draw) ?? "",
      this.rosterTable()));
    draw();
    return box;
  }

  historyTable() {
    const history = this.league.history(this.name);
    if (!history.length) return el("p", { class: "state" }, "No matchups yet.");
    const columns = [
      { key: "week", label: "Week", cls: "strong", dir: "asc", value: r => r.week,
        cell: r => el("a", { class: "team-link", href: "#/weekly/" + r.week }, String(r.week)) },
      { key: "opp", label: "Opponent", cls: "name", dir: "asc", value: r => r.opponent.toLowerCase(), cell: r => Widgets.team(r.opponent) },
      { key: "result", label: "Result", value: r => Widgets.RESULT_ORDER[r.result] ?? 0, cell: Widgets.result },
      { key: "score", label: "Categories", value: r => r.cat_wins - r.cat_losses, cell: Format.score },
      { key: "overall", label: "Week rank", dir: "asc", title: "Overall rank that week (1 = best)",
        value: r => r.overall_rank, cell: r => `${r.overall_rank} of ${r.of}`, tint: r => RankColor.ofRank(r.overall_rank, r.of) },
    ];
    return new SortableTable(columns, { id: "history", rows: history, defaultSort: null }).render();
  }

  /** Small gray text after a player's name: today's opponent (@ for away) over the tip-off time in
   *  New York time, like ESPN's roster; "-" with no game. Nothing when league.json has no NBA schedule. */
  todayGame(p) {
    const schedule = this.league.schedule;
    if (!schedule.available) return null;
    const today = schedule.teamOn(p.nba_team, NbaSchedule.nyDate(new Date()));
    if (!today) return el("span", { class: "today-game", title: "No game today" }, "-");
    const time = today.game.tbd ? "TBD" : new Date(today.game.start).toLocaleTimeString("en-US",
      { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    const opp = (today.home ? "" : "@") + today.opp;
    return el("span", { class: "today-game", title: `Today: ${today.home ? "vs" : "at"} ${today.opp}, ${time} ET` },
      el("span", {}, opp), el("span", {}, time));
  }

  render() {
    // Everything below the picker uses this team's theme color (see .team-theme in style.css).
    return [
      this.picker(),
      el("div", { class: "team-theme", style: Widgets.teamStyle(this.name) },
        el("div", { class: "team-bar" }, Page.head(Widgets.team(this.name, { link: false })), this.summary()),
        el("div", { class: "team-counts" }, this.rankChips(), this.positionCounts()),
        this.statLeaders(),
        this.bestPerformances(),
        this.roster(),
        el("h3", { class: "section-title" }, "Matchups"),
        this.historyTable()),
    ];
  }
}
