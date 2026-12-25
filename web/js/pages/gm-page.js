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

  playerHeadshot(player) {
    const initials = player.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("");
    const fallback = el("span", { class: "gm-headshot-fallback", "aria-hidden": "true" }, initials);
    const id = Number(player.id);
    return el("span", { class: "gm-headshot" }, fallback, id > 0 ? el("img", {
      src: `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`, alt: "",
      loading: "lazy", decoding: "async", onerror: event => event.currentTarget.remove(),
    }) : null);
  }

  playerCard(player, tone, games = null) {
    return el("div", { class: `gm-player ${tone}` }, this.playerHeadshot(player),
      el("span", { class: "gm-player-copy" }, this.playerName(player), this.playerMeta(player, games)));
  }

  moveSide(label, players, tone, games = new Map()) {
    return el("div", { class: `gm-side ${tone}` },
      el("span", { class: "gm-action" }, label),
      el("div", { class: "gm-package" }, players.map(player => this.playerCard(player, tone, games.get(player)))));
  }

  playerList(players) { return this.list(players.map(player => player.name)); }

  playerRankList(players) {
    return this.list(players.map(player => {
      const rank = this.gm.playerRank(player);
      return rank == null ? player.name : `${player.name} #${rank}`;
    }));
  }

  openDetails(title, content) {
    const dialog = el("dialog", { class: "dialog gm-details-dialog", "aria-labelledby": "gm-details-title" },
      el("h2", { id: "gm-details-title" }, title), ...content,
      el("div", { class: "dialog-actions" },
        el("button", { type: "button", class: "btn primary", onclick: () => dialog.close() }, "Done")));
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  detailsButton(title, buildContent) {
    return el("button", { type: "button", class: "btn gm-details-button", "aria-haspopup": "dialog",
      onclick: () => this.openDetails(title, buildContent()) }, "Details");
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
    const games = new Map([[move.add, move.addGames], [move.drop, move.dropGames]]);
    const title = `Add ${move.add.name}, drop ${move.drop.name}`;
    return el("article", { class: "gm-card", style: Widgets.teamStyle(this.name) },
      el("div", { class: "gm-card-number" }, `Option ${index + 1}`),
      el("div", { class: "gm-move" },
        this.moveSide("Add", [move.add], "add", games),
        el("span", { class: "gm-swap", "aria-hidden": "true" }, "↓"),
        this.moveSide("Drop", [move.drop], "drop", games)),
      el("div", { class: "gm-card-footer" },
        el("div", { class: "gm-category-tags" }, move.categories.map(c => this.categoryTag(c.category, c.delta))),
        this.detailsButton(title, () => [
          el("p", { class: "muted" }, `A short-term Week ${this.gm.week.number} streaming option against `
            + `${this.matchup?.opponent || "this week's opponent"}.`),
          el("div", { class: "gm-detail-move" },
            el("span", { class: "gm-detail-label" }, "Add"), this.playerCard(move.add, "add", move.addGames),
            el("span", { class: "gm-detail-label" }, "Drop"), this.playerCard(move.drop, "drop", move.dropGames)),
          el("p", { class: "gm-rationale" }, `Uses the remaining schedule to attack `
            + `${this.list(move.categories.map(c => c.category))}. Only NBA games that have not tipped off are counted.`),
        ])));
  }

  tradeCard(move, index) {
    const receives = move.receives || [move.receive], sends = move.sends || [move.send];
    const partnerHelp = move.partnerCategories.length
      ? ` ${move.partner} gets help in ${this.list(move.partnerCategories.map(c => c.category))}.`
      : " The package falls in a similar season-value range for the other team.";
    const title = `Trade with ${move.partner}`;
    return el("article", { class: "gm-card", style: Widgets.teamStyle(this.name) },
      el("div", { class: "gm-card-heading" },
        el("div", { class: "gm-card-number" }, `Trade idea ${index + 1}`),
        el("span", { class: "gm-trade-format" }, move.format || "1-for-1")),
      el("div", { class: "gm-trade-partner" }, "With ", Widgets.team(move.partner)),
      el("div", { class: "gm-move" },
        this.moveSide(`Receive${receives.length > 1 ? ` ${receives.length}` : ""}`, receives, "add"),
        el("span", { class: "gm-swap", "aria-hidden": "true" }, "↕"),
        this.moveSide(`Send${sends.length > 1 ? ` ${sends.length}` : ""}`, sends, "drop")),
      el("div", { class: "gm-card-footer" },
        el("div", { class: "gm-category-tags" }, move.categories.map(c => this.categoryTag(c.category))),
        this.detailsButton(title, () => [
          el("p", { class: "muted" }, `${move.format || "1-for-1"} season-long category fit.`),
          el("div", { class: "gm-detail-move" },
            el("span", { class: "gm-detail-label" }, "Receive"),
            el("div", { class: "gm-detail-package" }, receives.map(player => this.playerCard(player, "add"))),
            el("span", { class: "gm-detail-label" }, "Send"),
            el("div", { class: "gm-detail-package" }, sends.map(player => this.playerCard(player, "drop")))),
          el("p", { class: "gm-rationale" }, `${this.playerList(receives)} better `
            + `${receives.length === 1 ? "fits" : "fit"} ${this.name}'s season-long needs in `
            + `${this.list(move.categories.map(c => c.category))}.${partnerHelp}`),
          el("p", { class: "gm-rationale" }, `Contextual overall ranks: `
            + `${this.playerRankList([...receives, ...sends])} among ${this.gm.players.length} rostered players. `
            + "Ranks blend current all-category value with playing time and broad counting-stat production."),
          el("p", { class: "gm-rationale" }, move.format === "1-for-2"
            ? "The one-player side must contain the deal's highest-ranked player. The second player is also discounted for the extra roster spot when comparing package value."
            : "The players are kept in a similar contextual overall value range."),
        ])));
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
        "Three one-for-one and three 1-for-2 long-term trade fits when enough fair options qualify. Suggestions use completed-season category needs plus contextual player ranks, require the one-player side of a package to include the deal's best player, and prefer a return that also helps the other team."),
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
