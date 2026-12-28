import { BestPerformanceCards } from "../components/best-performances.js";
import { StatLeaders } from "../components/stat-leaders.js";
import { Widgets } from "../components/widgets.js";
import { Page } from "./page.js";
import { BestPerformances } from "../state/best-performances.js";
import { Session } from "../state/session.js";
import { TeamLeaders } from "../state/team-leaders.js";
import { WinChance } from "../state/win-chance.js";
import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { RankColor } from "../util/rank-color.js";

const el = Dom.el;

/** #/weekly/<n>: one week's matchups and each team's category stats for that week. */
export class WeeklyPage extends Page {
  get title() { return "Weekly Stats"; }

  constructor(param) {
    super(param);
    const weeks = this.league.weeks;
    this.week = weeks.find(w => String(w.number) === String(param)) || weeks[weeks.length - 1];
    this.index = weeks.indexOf(this.week);
    this.chance = new WinChance(this.league);
    this.showChance = this.chance.covers(this.week);
  }

  static go(week) { if (week) location.hash = "#/weekly/" + week.number; }

  picker() {
    const weeks = this.league.weeks;
    return Widgets.weekPicker(weeks, this.index, i => WeeklyPage.go(weeks[i]));
  }

  /** One card per matchup; rows come in pairs (team, opponent). In the week in progress each card
   *  also shows both teams' chance to win. */
  matchupCards() {
    const rows = this.week.rows;
    const seen = new Set();
    const pct = x => {
      const c = this.showChance && this.chance.of(x.team);
      return c ? el("span", { class: "chance", title: "Chance to win this matchup" }, WinChance.percent(c.win)) : null;
    };
    const ahead = x => this.showChance && this.chance.of(x.team)?.win > 0.5;
    const side = x => el("div", { class: "matchup-side" + (x.result === "W" ? " winner" : "") + (ahead(x) ? " ahead" : ""), style: Widgets.teamStyle(x.team) },
      Widgets.team(x.team), el("span", { class: "score" }, pct(x), Format.score(x), x.result === "Live" ? null : Widgets.result(x)));
    const cards = [];
    for (const r of rows) {
      if (seen.has(r.team)) continue;
      const o = rows.find(x => x.team === r.opponent && x.opponent === r.team);
      seen.add(r.team);
      if (o) seen.add(o.team);
      const session = Session.instance();
      const mine = session.isMine(r.team) || (o && session.isMine(o.team));
      cards.push(el("div", { class: "matchup" + (mine ? " mine" : "") }, side(r), o ? side(o) : null, o ? this.chanceBar(r, o) : null));
    }
    return el("div", { class: "matchups" }, cards);
  }

  /** A bar split between the two teams' chances to win, in their colors. */
  chanceBar(a, b) {
    const ca = this.showChance && this.chance.of(a.team), cb = this.showChance && this.chance.of(b.team);
    if (!ca || !cb) return null;
    const part = (x, c) => el("span", { style: { ...Widgets.teamStyle(x.team), "flex-grow": c.win } });
    return el("div", { class: "chance-bar", role: "img",
      "aria-label": `Chance to win: ${a.team} ${WinChance.percent(ca.win)}, ${b.team} ${WinChance.percent(cb.win)}` },
    part(a, ca), part(b, cb));
  }

  columns() {
    const n = this.week.rows.length;
    return [
      { key: "team", label: "Team", cls: "name", dir: "asc", value: r => r.team.toLowerCase(), cell: r => Widgets.team(r.team) },
      { key: "opp", label: "Opponent", cls: "name", group: "Matchup", dir: "asc", value: r => r.opponent.toLowerCase(),
        cell: r => Widgets.team(r.opponent) },
      ...(this.week.final ? [{ key: "result", label: "Result", group: "Matchup", value: r => Widgets.RESULT_ORDER[r.result] ?? 0, cell: Widgets.result }] : []),
      ...(this.showChance ? [{ key: "win", label: "Win %", group: "Matchup",
        title: "Chance to win the matchup: the score so far plus the rest of the week played out " +
          `${this.chance.simulations.toLocaleString()} times from season averages and games left`,
        value: r => this.chance.of(r.team)?.win ?? -1, cell: r => {
          const percent = WinChance.percent(this.chance.of(r.team)?.win);
          return el("a", { class: "win-projection-link", href: "#/projections",
            "aria-label": `View projections: ${r.team} ${percent} win chance` }, percent);
        },
        tint: r => (this.chance.of(r.team) ? 1 - this.chance.of(r.team).win : null) }] : []),
      { key: "cw", label: "Cat W", group: "Matchup", value: r => r.cat_wins },
      { key: "cl", label: "Cat L", group: "Matchup", dir: "asc", value: r => r.cat_losses },
      { key: "ct", label: "Cat T", group: "Matchup", value: r => r.cat_ties },
      { key: "avg", label: "Avg rank", group: "Overall", dir: "asc", title: "Average of the 9 category ranks this week",
        value: r => r.avg_rank, cell: r => Format.two(r.avg_rank) },
      { key: "overall", label: "Overall", group: "Overall", dir: "asc", cls: "strong",
        title: "Week rank by average category rank (1 = best)", value: r => r.overall_rank,
        tint: r => RankColor.ofRank(r.overall_rank, n) },
      ...this.categoryColumns(n, "Category stats", "Weekly rank (1 = best)"),
    ];
  }

  /** This week's counting-stat leaders across every fantasy team. */
  statLeaders() {
    const players = Object.values(this.week.players || {}).flat();
    if (!players.length) return null;
    const leaders = TeamLeaders.forLeague([this.week]).week(this.week.number);
    return el("section", { class: "stat-leaders" },
      el("h3", { class: "section-title" }, "Weekly stat leaders"),
      StatLeaders.grid(leaders, name => this.league.playerTeam(name)));
  }

  /** Best individual NBA game in each counting category across this fantasy week. */
  bestPerformances() {
    const results = BestPerformances.forLeague([this.week]).week(this.week.number);
    if (!results.some(result => result.entries.length)) return null;
    return el("section", { class: "best-performances league-performances" },
      el("h3", { class: "section-title" }, "Week-best performances"),
      BestPerformanceCards.grid(results, { showTeam: true, collapseTies: true }));
  }

  render() {
    if (!this.week) return [el("p", { class: "state" }, "No matchups yet.")];
    const wk = this.week;
    const { toggle, table } = this.switchableTable(() => this.columns(), {
      id: "weekly", rows: wk.rows, defaultSort: { key: "overall", dir: "asc" }, rowClass: Widgets.mineRow, rowStyle: Widgets.teamRow,
    });
    const status = el("span", { class: "badge " + (wk.final ? "T" : "Live") }, wk.final ? "Final" : "Live");
    return [
      Page.head([`Week ${wk.number} `, status], this.picker()),
      this.matchupCards(),
      this.statLeaders(),
      this.bestPerformances(),
      el("div", { class: "page-head", style: { "margin-top": "22px" } },
        el("h3", { class: "section-title", style: { margin: 0 } }, "Category breakdown"),
        toggle),
      table,
    ];
  }
}
