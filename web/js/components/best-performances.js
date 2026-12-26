import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { Widgets } from "./widgets.js";

const el = Dom.el;

/** Record-style single-game performance cards, deliberately distinct from cumulative leaders. */
export class BestPerformanceCards {
  static team(team) {
    return el("span", { class: "performance-team", style: Widgets.teamStyle(team) },
      Widgets.dot(team), el("a", { class: "team-link", href: Widgets.teamHref(team) }, team));
  }

  static entry(performance, { showTeam, showWeek }) {
    const meta = [];
    const teams = performance.teams || (performance.team ? [performance.team] : []);
    const weeks = performance.weeks || (performance.week != null ? [performance.week] : []);
    if (showTeam) meta.push(...teams.map(team => BestPerformanceCards.team(team)));
    if (showWeek) meta.push(...weeks.map(week => el("a", { class: "performance-week", href: `#/weekly/${week}` },
      `Week ${week}`)));
    return el("div", { class: "performance-entry" },
      el("div", { class: "performance-player" }, performance.name),
      meta.length ? el("div", { class: "performance-meta" }, meta) : null);
  }

  /** One player can match a season record in several weeks; a tie count is people, not games. */
  static players(entries) {
    const players = new Map();
    for (const entry of entries) {
      const key = entry.id != null ? `id:${entry.id}` : `name:${entry.name}`;
      if (!players.has(key)) players.set(key, { ...entry, teams: [], weeks: [] });
      const player = players.get(key);
      if (entry.team && !player.teams.includes(entry.team)) player.teams.push(entry.team);
      if (entry.week != null && !player.weeks.includes(entry.week)) player.weeks.push(entry.week);
    }
    return [...players.values()];
  }

  static entries(result, options) {
    const entries = result.entries.length
      ? result.entries.map(entry => BestPerformanceCards.entry(entry, options))
      : [el("div", { class: "performance-player empty" }, "No game data")];
    if (!options.collapseTies || result.entries.length < 2) {
      return el("div", { class: "performance-entries" }, entries);
    }
    const count = result.entries.length;
    return el("details", { class: "performance-tie" },
      el("summary", { class: "performance-tie-summary", "aria-label": `${result.category}: ${count}-way tie` },
        el("span", { class: "performance-tie-label" }, `${count}-way tie`),
        el("span", { class: "performance-tie-caret", "aria-hidden": "true" })),
      el("div", { class: "performance-entries" }, entries));
  }

  static card(result, options) {
    const value = Format.category(result.category, result.value);
    const entries = options.collapseTies ? BestPerformanceCards.players(result.entries) : result.entries;
    const displayed = { ...result, entries };
    const names = entries.length
      ? entries.map(entry => `${entry.name}${entry.teams?.length ? ` (${entry.teams.join(", ")})` : entry.team ? ` (${entry.team})` : ""}${options.showWeek ? `, ${entry.weeks?.map(week => `Week ${week}`).join(", ") || `Week ${entry.week}`}` : ""}`).join(" / ")
      : "No game data";
    return el("div", { class: "performance-card", title: `${result.category}: ${names}${result.value == null ? "" : ` (${value})`}` },
      el("div", { class: "performance-category" }, result.category),
      el("div", { class: "performance-value" }, value),
      BestPerformanceCards.entries(displayed, options));
  }

  static grid(results, options = {}) {
    const settings = { showTeam: false, showWeek: false, collapseTies: false, ...options };
    return el("div", { class: "performance-grid" },
      results.map(result => BestPerformanceCards.card(result, settings)));
  }
}
