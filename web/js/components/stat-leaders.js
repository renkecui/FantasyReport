import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";

const el = Dom.el;

/** The stat-leader cards shared by the Teams, Weekly and Season pages. */
export class StatLeaders {
  static card(result) {
    const names = result.names.length ? result.names.join(" / ") : "No stats";
    const value = Format.category(result.category, result.value);
    return el("div", {
      class: "leader-card",
      title: `${result.category}: ${names}${result.value == null ? "" : ` (${value})`}`,
    },
    el("div", { class: "leader-category" }, result.category),
    el("div", { class: "leader-player" }, names),
    el("div", { class: "leader-value" }, value));
  }

  static grid(results) {
    return el("div", { class: "leader-grid" }, results.map(result => StatLeaders.card(result)));
  }
}
