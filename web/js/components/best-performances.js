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
    if (showTeam && performance.team) meta.push(BestPerformanceCards.team(performance.team));
    if (showWeek) meta.push(el("a", { class: "performance-week", href: `#/weekly/${performance.week}` },
      `Week ${performance.week}`));
    return el("div", { class: "performance-entry" },
      el("div", { class: "performance-player" }, performance.name),
      meta.length ? el("div", { class: "performance-meta" }, meta) : null);
  }

  static card(result, options) {
    const value = Format.category(result.category, result.value);
    const names = result.entries.length
      ? result.entries.map(entry => `${entry.name}${entry.team ? ` (${entry.team})` : ""}${options.showWeek ? `, Week ${entry.week}` : ""}`).join(" / ")
      : "No game data";
    return el("div", { class: "performance-card", title: `${result.category}: ${names}${result.value == null ? "" : ` (${value})`}` },
      el("div", { class: "performance-category" }, result.category),
      el("div", { class: "performance-value" }, value),
      el("div", { class: "performance-entries" },
        result.entries.length
          ? result.entries.map(entry => BestPerformanceCards.entry(entry, options))
          : el("div", { class: "performance-player empty" }, "No game data")));
  }

  static grid(results, options = {}) {
    const settings = { showTeam: false, showWeek: false, ...options };
    return el("div", { class: "performance-grid" },
      results.map(result => BestPerformanceCards.card(result, settings)));
  }
}
