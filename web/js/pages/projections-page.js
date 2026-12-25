import { SortableTable } from "../components/sortable-table.js";
import { Widgets } from "../components/widgets.js";
import { Page } from "./page.js";
import { Session } from "../state/session.js";
import { StarterGames } from "../state/starter-games.js";
import { WinChance } from "../state/win-chance.js";
import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { RankColor } from "../util/rank-color.js";

const el = Dom.el;

/** #/projections: this week's projected totals and matchup chances, plus playoff likelihood. */
export class ProjectionsPage extends Page {
  get title() { return "Projections"; }

  constructor(param) {
    super(param);
    this.week = this.league.liveWeek;
    this.chance = new WinChance(this.league);
    this.starterGames = new StarterGames(this.league);
    this.showWeekly = this.chance.covers(this.week);
    this.showProjected = this.showWeekly && this.week.rows.some(r => this.chance.of(r.team)?.projected);
    this.playoff = this.league.data.playoff_chance || {};
  }

  weeklyRows() {
    if (!this.showProjected) return [];
    const byTeam = new Map(this.week.rows.map(r => [r.team, r]));
    return this.league.standings.flatMap(team => byTeam.has(team) ? [byTeam.get(team)] : []);
  }

  average(team) {
    const completed = this.league.data.season_completed?.find(r => r.team === team);
    if (completed?.weeks === 0) return {};  // no finished week yet: nothing to compare with
    return completed?.per_week?.stats || this.league.seasonRow(team)?.per_week?.stats || {};
  }

  projectionCell(row, cat) {
    const value = this.chance.of(row.team)?.projected?.[cat];
    const average = this.average(row.team)[cat];
    if (value == null) return "–";
    if (!Number.isFinite(Number(average))) return el("span", { class: "projection-cell" },
      el("span", { class: "projection-value" }, Format.perWeek(cat, value)),
      el("span", { class: "projection-delta even" }, "No prior avg"));
    const difference = value - average;
    const favorable = this.league.lowerIsBetter.includes(cat) ? -difference : difference;
    const close = Math.abs(difference) < (Format.PCT.has(cat) ? 0.0005 : 0.05);
    const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
    const amount = Format.PCT.has(cat) ? `${Math.abs(difference * 100).toFixed(1)} pp` : Format.one(Math.abs(difference));
    const verdict = close ? "even" : favorable > 0 ? "better" : "worse";
    return el("span", { class: "projection-cell" },
      el("span", { class: "projection-value" }, Format.perWeek(cat, value)),
      el("span", { class: `projection-delta ${verdict}` }, `${sign}${amount} vs avg`,
        close ? null : el("span", { class: "sr-only" }, ` (${verdict})`)));
  }

  projectionColumns(rows) {
    return [
      { key: "team", label: "Team", cls: "name", resetsSort: true, title: "Current ESPN standings order",
        cell: r => Widgets.team(r.team) },
      { key: "opp", label: "Opponent", cls: "name", group: "Matchup", dir: "asc",
        value: r => r.opponent.toLowerCase(), cell: r => Widgets.team(r.opponent) },
      { key: "win", label: "Win %", group: "Matchup", value: r => this.chance.of(r.team)?.win ?? -1,
        cell: r => WinChance.percent(this.chance.of(r.team)?.win),
        tint: r => this.chance.of(r.team) ? 1 - this.chance.of(r.team).win : null },
      ...this.league.categories.map(cat => {
        const values = rows.map(r => this.chance.of(r.team)?.projected?.[cat]).filter(v => v != null);
        return {
          key: "cat:" + cat, label: cat, group: "Projected final stats",
          dir: this.league.lowerIsBetter.includes(cat) ? "asc" : "desc",
          title: `${cat}: projected final value; second line is versus this team's completed-week average`,
          value: r => this.chance.of(r.team)?.projected?.[cat] ?? 0,
          cell: r => this.projectionCell(r, cat),
          tint: r => {
            const v = this.chance.of(r.team)?.projected?.[cat];
            return v == null ? null : RankColor.within(v, values, this.league.lowerIsBetter.includes(cat));
          },
        };
      }),
    ];
  }

  chanceBar(a, b) {
    const ca = this.chance.of(a.team), cb = this.chance.of(b.team);
    const part = (row, chance) => el("span", { style: { ...Widgets.teamStyle(row.team), "flex-grow": chance.win } });
    return el("div", { class: "chance-bar", role: "img",
      "aria-label": `Chance to win: ${a.team} ${WinChance.percent(ca.win)}, ${b.team} ${WinChance.percent(cb.win)}` },
    part(a, ca), part(b, cb));
  }

  /** Starter games used / the whole week's saved ESPN starting-lineup schedule. */
  gamesCount(team) {
    const count = this.starterGames.count(team);
    if (!count) return null;
    const exact = this.starterGames.scheduledTotal(team) != null;
    const week = this.starterGames.week?.number;
    const detail = count.byDay
      ? `${count.played} starter games used (including OUT/DNP after tip-off) / ${count.total} `
        + (exact ? "scheduled in ESPN's saved starting lineups" : "total, with missing future lineups estimated")
      : `${count.played} games used by the current starters / ${count.total} including estimated games left`;
    return el("span", { class: "projection-games", title: `${week ? `Week ${week}: ` : ""}${detail}` },
      `${count.played}/${count.total} GP`);
  }

  matchupCards() {
    if (!this.showWeekly) return el("p", { class: "state projection-state" },
      "Weekly projections will appear when a matchup is in progress and the NBA schedule is available.");
    const seen = new Set(), cards = [];
    for (const row of this.week.rows) {
      if (seen.has(row.team)) continue;
      const other = this.week.rows.find(r => r.team === row.opponent && r.opponent === row.team);
      if (!other) continue;
      seen.add(row.team); seen.add(other.team);
      const mine = Session.instance().isMine(row.team) || Session.instance().isMine(other.team);
      const side = r => el("div", { class: "matchup-side", style: Widgets.teamStyle(r.team) },
        Widgets.team(r.team), el("span", { class: "score" },
          this.gamesCount(r.team),
          el("span", { class: "chance" }, WinChance.percent(this.chance.of(r.team)?.win)), Format.score(r)));
      const categories = el("div", { class: "chance-categories" }, this.league.categories.map(cat => {
        const a = this.chance.of(row.team)?.categories?.[cat];
        const b = this.chance.of(other.team)?.categories?.[cat];
        return el("div", { class: "chance-category", title: `Chance to win ${cat}` },
          el("span", { class: "chance-category-name" }, cat),
          el("span", { style: Widgets.teamStyle(row.team) }, WinChance.percent(a)),
          el("span", { class: "chance-category-separator" }, "–"),
          el("span", { style: Widgets.teamStyle(other.team) }, WinChance.percent(b)));
      }));
      cards.push(el("article", { class: "matchup projection-matchup" + (mine ? " mine" : "") },
        side(row), side(other), this.chanceBar(row, other),
        el("div", { class: "chance-detail-title" }, "Category win chance"), categories));
    }
    return el("div", { class: "projection-matchups" }, cards);
  }

  projectionState() {
    return el("p", { class: "state projection-state" }, this.showWeekly
      ? "Projected final stats will appear after the next league-data refresh."
      : "Weekly projections will appear when a matchup is in progress and the NBA schedule is available.");
  }

  playoffRows() {
    const chance = this.playoff.teams || {};
    const season = this.league.data.season_completed || this.league.season;
    return this.league.standings.flatMap(team => {
      const row = season.find(r => r.team === team);
      return row && chance[team] ? [{ ...row, ...chance[team], seed: this.league.standings.indexOf(team) + 1 }] : [];
    });
  }

  /** Whether every team makes the playoffs, so only the finishing order is open. */
  get everyoneQualifies() { return this.playoff.playoff_teams >= this.league.teamNames.length; }

  playoffTable() {
    const rows = this.playoffRows();
    if (!rows.length) return el("p", { class: "state projection-state" },
      "Playoff likelihood will appear after the next data refresh supplies ESPN's playoff settings and schedule.");
    // Keep the older first-place view until the next data refresh supplies bye and last chances.
    const hasFinishChances = rows.every(r => r.bye != null && r.last != null && r.place != null);
    const hasOldPlaces = rows.every(r => r.first != null && r.place != null);
    const showMake = (!hasFinishChances && !hasOldPlaces) || !this.everyoneQualifies;
    const columns = [
      { key: "team", label: "Team", cls: "name", resetsSort: true, title: "Current ESPN standings order",
        cell: r => Widgets.team(r.team) },
      { key: "seed", label: "Current", group: "Standings", dir: "asc", value: r => r.seed,
        cell: r => Format.ordinal(r.seed) },
      { key: "record", label: "Record", group: "Standings", value: r => r.wins + 0.5 * r.ties, cell: r => r.record },
      showMake ? { key: "make", label: "Playoff %", group: "Projection", cls: "strong", value: r => r.make,
        cell: r => WinChance.percent(r.make), tint: r => 1 - r.make } : null,
      ...(hasFinishChances ? [
        { key: "bye", label: "Bye %", group: "Projection", cls: "strong", value: r => r.bye,
          title: "Chance to finish as a top-two seed and earn a first-round bye",
          cell: r => WinChance.percent(r.bye), tint: r => 1 - r.bye },
        { key: "last", label: "Last %", group: "Projection", cls: "strong", value: r => r.last,
          title: "Chance to finish the regular season in last place",
          cell: r => WinChance.percent(r.last), tint: r => r.last },
        { key: "place", label: "Avg finish", group: "Projection", dir: "asc", value: r => r.place,
          title: "Average finishing place across the simulations", cell: r => Format.one(r.place),
          tint: r => (r.place - 1) / Math.max(1, rows.length - 1) },
      ] : hasOldPlaces ? [
        { key: "first", label: "1st %", group: "Projection", cls: "strong", value: r => r.first,
          title: "Chance to finish the regular season in first place", cell: r => WinChance.percent(r.first),
          tint: r => 1 - r.first },
        { key: "place", label: "Avg finish", group: "Projection", dir: "asc", value: r => r.place,
          title: "Average finishing place across the simulations", cell: r => Format.one(r.place),
          tint: r => (r.place - 1) / Math.max(1, rows.length - 1) },
      ] : []),
    ].filter(Boolean);
    return new SortableTable(columns, { id: "playoff-projection", rows,
      defaultSort: { key: hasFinishChances ? "bye" : showMake ? "make" : "first", dir: "desc" },
      rowClass: Widgets.mineRow, rowStyle: Widgets.teamRow }).render();
  }

  render() {
    const rows = this.weeklyRows();
    const table = rows.length ? new SortableTable(this.projectionColumns(rows), {
      id: "weekly-projection", rows, defaultSort: null, rowClass: Widgets.mineRow, rowStyle: Widgets.teamRow,
    }).render() : null;
    const simulations = (this.playoff.simulations || 0).toLocaleString();
    const places = this.playoff.playoff_teams;
    return [
      Page.head("Projections", "Live estimates for this week and the rest of the fantasy season."),
      el("section", { class: "projection-section" },
        el("h3", { class: "section-title" }, this.week ? `Projected stats · Week ${this.week.number}` : "Projected stats this week"),
        el("p", { class: "section-note" }, "Expected final totals include stats already recorded plus season-average production from NBA games that are not over. A game being played contributes the estimated share still to go, based on its start time. For each remaining day, available current-roster players fill the league's active slots, highest season minutes first; this estimate does not use ESPN's saved future lineups. The smaller line compares with that team's average completed week."),
        table || this.projectionState()),
      ...(this.showWeekly ? [el("section", { class: "projection-section" },
        el("h3", { class: "section-title" }, "Matchup win likelihood"),
        el("p", { class: "section-note" }, `Overall and category chances from ${this.chance.simulations.toLocaleString()} simulations of the rest of Week ${this.week.number}. GP is starter games used / the whole week's schedule currently saved on ESPN (or an estimate when a saved day is unavailable); OUT/DNP games count as used after tip-off.`),
        this.matchupCards())] : []),
      el("section", { class: "projection-section" },
        el("h3", { class: "section-title" }, this.everyoneQualifies ? "Regular-season finish" : "Playoff likelihood"),
        el("p", { class: "section-note" }, places
          ? `${simulations} rest-of-season simulations ${this.everyoneQualifies
            ? "of the final standings. Every team makes the playoffs in this league; the top two seeds earn a first-round bye."
            : `for ESPN's ${places} playoff places.`} The live matchup uses the forecast above; future weeks use completed matchup and category performance. Equal records use head-to-head results first, then category strength and current ESPN order.`
          : "Estimated from the current standings, live matchup forecast, remaining ESPN schedule and completed-season performance."),
        this.playoffTable()),
    ];
  }
}
