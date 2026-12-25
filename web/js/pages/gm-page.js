import { Dropdown } from "../components/dropdown.js";
import { Widgets } from "../components/widgets.js";
import { GmRecommendations } from "../state/gm-recommendations.js";
import { Session } from "../state/session.js";
import { Dom } from "../util/dom.js";
import { Format } from "../util/format.js";
import { Page } from "./page.js";

const el = Dom.el;

/** #/gm/<team>: matchup-focused waiver moves and season-focused trade fits for one team. */
export class GmPage extends Page {
  get title() { return "GM"; }

  constructor(param, previous = null) {
    super(param);
    const names = this.league.teamNames, session = Session.instance();
    this.name = names.includes(param) ? param
      : (previous?.name && names.includes(previous.name) ? previous.name
        : session.loggedIn && names.includes(session.team) ? session.team : names[0]);
    this.gm = new GmRecommendations(this.league);
    this.matchup = this.gm.matchup(this.name);
  }

  teamPicker() {
    return new Dropdown({
      label: "Team", selected: this.name,
      items: this.league.teamNames.map(name => ({ value: name,
        label: name + (Session.instance().isMine(name) ? " (you)" : "") })),
      onPick: name => { location.hash = "#/gm/" + encodeURIComponent(name); },
    }).render();
  }

  playerName(player) {
    return el("span", { class: "gm-player-name" }, player.name,
      player.status ? el("span", { class: "badge status" }, player.status) : null);
  }

  playerMeta(player, games = null) {
    const details = [player.positions, player.nba_team, games == null ? null : `${games} game${games === 1 ? "" : "s"} left`]
      .filter(Boolean);
    return el("span", { class: "gm-player-meta" }, details.join(" · "));
  }

  needChips(needs, kind) {
    return el("div", { class: "gm-needs", "aria-label": kind === "matchup" ? "Matchup category priorities" : "Season category needs" },
      needs.slice(0, 4).map(need => {
        const detail = kind === "matchup"
          ? `${Format.perWeek(need.category, need.mine)} vs ${Format.perWeek(need.category, need.theirs)}`
          : `#${need.rank} of ${this.league.teamNames.length}`;
        return el("div", { class: "gm-need" },
          el("span", { class: "gm-need-category" }, need.category),
          el("span", { class: "gm-need-detail" }, detail),
          kind === "matchup" && need.chance != null
            ? el("span", { class: "gm-need-chance" }, `${Math.round(need.chance * 100)}% win`) : null);
      }));
  }

  categoryTag(category, delta = null) {
    let detail = "";
    if (delta != null && !GmRecommendations.PERCENT.has(category)) {
      detail = category === "TO" ? ` · ${Format.one(delta)} fewer` : ` · +${Format.one(delta)}`;
    }
    return el("span", { class: "gm-category-tag" }, category + detail);
  }

  waiverCard(move, index) {
    return el("article", { class: "gm-card", style: Widgets.teamStyle(this.name) },
      el("div", { class: "gm-card-number" }, `Option ${index + 1}`),
      el("div", { class: "gm-move" },
        el("div", { class: "gm-player add" }, el("span", { class: "gm-action" }, "Add"),
          this.playerName(move.add), this.playerMeta(move.add, move.addGames)),
        el("span", { class: "gm-swap", "aria-hidden": "true" }, "↓"),
        el("div", { class: "gm-player drop" }, el("span", { class: "gm-action" }, "Drop"),
          this.playerName(move.drop), this.playerMeta(move.drop, move.dropGames))),
      el("div", { class: "gm-category-tags" }, move.categories.map(c => this.categoryTag(c.category, c.delta))),
      el("p", { class: "gm-rationale" }, `Uses the remaining schedule to attack ${this.list(move.categories.map(c => c.category))} `
        + `against ${this.matchup?.opponent || "this week's opponent"}.`));
  }

  tradeCard(move, index) {
    const partnerHelp = move.partnerCategories.length
      ? ` ${move.partner} gets help in ${this.list(move.partnerCategories.map(c => c.category))}.`
      : " The players fall in a similar season-value range.";
    return el("article", { class: "gm-card", style: Widgets.teamStyle(this.name) },
      el("div", { class: "gm-card-number" }, `Trade idea ${index + 1}`),
      el("div", { class: "gm-trade-partner" }, "With ", Widgets.team(move.partner)),
      el("div", { class: "gm-move" },
        el("div", { class: "gm-player add" }, el("span", { class: "gm-action" }, "Receive"),
          this.playerName(move.receive), this.playerMeta(move.receive)),
        el("span", { class: "gm-swap", "aria-hidden": "true" }, "↕"),
        el("div", { class: "gm-player drop" }, el("span", { class: "gm-action" }, "Send"),
          this.playerName(move.send), this.playerMeta(move.send))),
      el("div", { class: "gm-category-tags" }, move.categories.map(c => this.categoryTag(c.category))),
      el("p", { class: "gm-rationale" }, `${move.receive.name} better fits ${this.name}'s season-long needs in `
        + `${this.list(move.categories.map(c => c.category))}.${partnerHelp}`));
  }

  list(items) {
    if (items.length < 2) return items[0] || "the priority categories";
    return items.length === 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
  }

  waiverSection() {
    const needs = this.gm.matchupNeeds(this.name);
    const moves = this.gm.recommendWaivers(this.name);
    let content;
    if (!this.matchup || !needs.length) {
      content = el("p", { class: "state projection-state" },
        "Waiver recommendations appear while a matchup is live and projected final stats are available.");
    } else if (!this.league.data.free_agents?.length) {
      content = el("p", { class: "state projection-state" },
        "The ESPN free-agent pool will be available after the next league-data refresh.");
    } else if (!moves.length) {
      content = el("p", { class: "state projection-state" },
        "No healthy free agent with a game left grades as a useful short-term swap right now.");
    } else {
      content = el("div", { class: "gm-grid" }, moves.map((move, i) => this.waiverCard(move, i)));
    }
    return el("section", { class: "gm-section" },
      el("h3", { class: "section-title" }, "Waiver recommendations"),
      el("p", { class: "section-note" }, this.matchup
        ? `Short-term add/drop ideas for Week ${this.gm.week.number} versus ${this.matchup.opponent}. They prioritize close projected categories and only count NBA games that have not tipped off yet.`
        : "Short-term moves based on the current matchup's projected category totals and games remaining."),
      needs.length ? this.needChips(needs, "matchup") : null, content);
  }

  tradeSection() {
    const needs = this.gm.seasonNeeds(this.name);
    const moves = this.gm.recommendTrades(this.name);
    return el("section", { class: "gm-section" },
      el("h3", { class: "section-title" }, "Trade recommendations"),
      el("p", { class: "section-note" },
        "Long-term one-for-one trade fits based on completed-season category ranks against the whole league. Suggestions keep the players in a similar overall value range and prefer deals that address a need for both teams."),
      needs.length ? this.needChips(needs, "season") : null,
      moves.length ? el("div", { class: "gm-grid" }, moves.map((move, i) => this.tradeCard(move, i)))
        : el("p", { class: "state projection-state" },
          "Trade ideas will appear after enough season stats are available to identify category needs and fair fits."));
  }

  render() {
    return [
      Page.head("GM", `Roster ideas for ${this.name}.`, this.teamPicker()),
      el("p", { class: "gm-disclaimer" },
        "These are statistical starting points, not transaction predictions. Check ESPN for roster locks, acquisition limits, player news, and trade approval rules before acting."),
      this.waiverSection(), this.tradeSection(),
    ];
  }
}
