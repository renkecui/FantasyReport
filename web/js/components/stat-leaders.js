import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { Widgets } from "./widgets.js";

const el = Dom.el;

/** The stat-leader cards shared by the Teams, Weekly and Season pages. */
export class StatLeaders {
  static player(name, teamOf) {
    const team = teamOf(name);
    const teamLabel = team
      ? el("span", { class: "leader-team", style: Widgets.teamStyle(team) },
        Widgets.dot(team), el("a", { class: "team-link", href: Widgets.teamHref(team) }, team))
      : el("span", { class: "leader-team free-agent" }, "Free agent");
    return el("span", { class: "leader-player-entry" },
      el("span", { class: "leader-player-name" }, name), teamLabel);
  }

  static card(result, teamOf = null) {
    const names = result.names.length ? result.names.join(" / ") : "No stats";
    const titledNames = teamOf && result.names.length
      ? result.names.map(name => `${name} (${teamOf(name) || "Free agent"})`).join(" / ")
      : names;
    const value = Format.category(result.category, result.value);
    return el("div", {
      class: "leader-card",
      title: `${result.category}: ${titledNames}${result.value == null ? "" : ` (${value})`}`,
    },
    el("div", { class: "leader-category" }, result.category),
    el("div", { class: `leader-player${teamOf ? " with-team" : ""}` },
      teamOf && result.names.length ? result.names.map(name => StatLeaders.player(name, teamOf)) : names),
    el("div", { class: "leader-value" }, value));
  }

  static grid(results, teamOf = null) {
    return el("div", { class: "leader-grid" }, results.map(result => StatLeaders.card(result, teamOf)));
  }
}
