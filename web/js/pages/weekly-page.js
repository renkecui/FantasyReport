import { SortableTable } from "../components/sortable-table.js";
import { Widgets } from "../components/widgets.js";
import { Page } from "./page.js";
import { Session } from "../state/session.js";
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
      Widgets.team(x.team), el("span", { class: "score" }, pct(x), Format.score(x), Widgets.result(x)));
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

  /** Win chance by category: each team's chance to win the matchup and each category. */
  chanceColumns() {
    const p = WinChance.percent;
    const of = r => this.chance.of(r.team);
    return [
      { key: "team", label: "Team", cls: "name", dir: "asc", value: r => r.team.toLowerCase(), cell: r => Widgets.team(r.team) },
      { key: "opp", label: "Opponent", cls: "name", dir: "asc", value: r => r.opponent.toLowerCase(), cell: r => Widgets.team(r.opponent) },
      { key: "score", label: "Now", title: "Category score so far", value: r => r.cat_wins - r.cat_losses, cell: Format.score },
      { key: "win", label: "Win", cls: "strong", title: "Chance to win the matchup (a category tie counts half)",
        value: r => of(r).win, cell: r => p(of(r).win), tint: r => 1 - of(r).win },
      ...this.league.categories.map(cat => ({
        key: "chance:" + cat, label: cat, group: "Chance to win each category",
        title: `Chance to win ${cat}` + (cat === "TO" ? " (fewest turnovers)" : ""),
        value: r => of(r).categories[cat], cell: r => p(of(r).categories[cat]),
        tint: r => 1 - of(r).categories[cat],
      })),
    ];
  }

  winChance() {
    const rows = this.week.rows.filter(r => this.chance.of(r.team));
    if (!rows.length) return [];
    const runs = this.chance.simulations.toLocaleString();
    return [
      el("div", { class: "page-head", style: { "margin-top": "22px" } },
        el("div", {}, el("h3", { class: "section-title", style: { margin: 0 } }, "Win chance"),
          el("p", {}, `The score so far plus the rest of the week played out ${runs} times, from each player's ` +
            "season averages and the NBA games he has left (injured players sit). Updates with every refresh."))),
      new SortableTable(this.chanceColumns(), {
        id: "win-chance", rows, defaultSort: { key: "win", dir: "desc" }, rowClass: Widgets.mineRow, rowStyle: Widgets.teamRow,
      }).render(),
    ];
  }

  columns() {
    const n = this.week.rows.length;
    return [
      { key: "team", label: "Team", cls: "name", dir: "asc", value: r => r.team.toLowerCase(), cell: r => Widgets.team(r.team) },
      { key: "opp", label: "Opponent", cls: "name", group: "Matchup", dir: "asc", value: r => r.opponent.toLowerCase(),
        cell: r => Widgets.team(r.opponent) },
      { key: "result", label: "Result", group: "Matchup", value: r => Widgets.RESULT_ORDER[r.result] ?? 0, cell: Widgets.result },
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

  render() {
    if (!this.week) return [el("p", { class: "state" }, "No matchups yet.")];
    const wk = this.week;
    const { toggle, table } = this.switchableTable(() => this.columns(), {
      id: "weekly", rows: wk.rows, defaultSort: { key: "overall", dir: "asc" }, rowClass: Widgets.mineRow, rowStyle: Widgets.teamRow,
    });
    const status = el("span", { class: "badge " + (wk.final ? "T" : "Live") }, wk.final ? "Final" : "Live");
    return [
      Page.head([`Week ${wk.number} `, status],
        wk.final ? "Final results." : "In progress: results update as games are played.", this.picker()),
      this.matchupCards(),
      ...(this.showChance ? this.winChance() : []),
      el("div", { class: "page-head", style: { "margin-top": "22px" } },
        el("div", {}, el("h3", { class: "section-title", style: { margin: 0 } }, "Category breakdown"),
          el("p", {}, "Ranks compare every team this week. Ties share the better rank.")),
        toggle),
      table,
    ];
  }
}
