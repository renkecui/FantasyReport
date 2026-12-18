/*
 * The league website. One class per file (web/js/):
 *   Dom, Format, RankColor        stateless helpers (static methods)
 *   ThemeAssignment               which theme each team has (shared with the Worker)
 *   Preferences (singleton)       per-viewer settings kept in localStorage
 *   League (singleton)            the loaded league.json and lookups on it
 *   ApiClient (singleton)         calls the Cloudflare Worker (login, themes)
 *   Session (singleton)           who is logged in (a session token, never the password)
 *   TeamThemes (singleton)        each team's color theme
 *   Widgets                       small shared pieces: team names, result badges, switches
 *   SortableTable                 a table whose columns sort on click
 *   LineChart, Dropdown           a team-by-week line chart; a drop-down list
 *   LoginGate                     the login screen shown instead of the site until you log in
 *   AccountMenu, ThemeDialog      the header's account menu and its theme dialog
 *   Page → SeasonPage, WeeklyPage, TeamPage, SchedulePage, ChartsPage, HelpPage
 *   Router                        #/season, #/weekly/<n>, #/team/<name>, #/schedule/<n>, #/charts, #/help → a page
 *   App (singleton)               loads everything, draws the header, starts the router
 * loading-skeleton.js (a plain script, not a module) draws the page's shape in gray while App loads.
 */
import { AccountMenu } from "./components/account-menu.js";
import { LoginGate } from "./components/login-gate.js";
import { Router } from "./router.js";
import { ApiClient } from "./state/api-client.js";
import { League } from "./state/league.js";
import { Session } from "./state/session.js";
import { TeamThemes } from "./state/team-themes.js";
import { Dom } from "./util/dom.js";
import { Format } from "./util/format.js";

const el = Dom.el;

/** Starts the site: loads the league and themes, then shows the login screen or the current page. */
export class App {
  static #instance = null;

  static instance() { return (App.#instance ??= new App()); }

  constructor() {
    if (App.#instance) throw new Error("App is a singleton; use App.instance()");
    this.main = document.getElementById("main");
    this.router = new Router(this.main, document.querySelector(".tabs"), () => this.locked);
    this.account = new AccountMenu(document.getElementById("account"), () => this.refresh());
    this.gate = new LoginGate(this.main, () => this.refresh());
  }

  /** With login set up (the Worker's address in index.html), nobody sees the site until they log in. */
  get locked() { return ApiClient.instance().enabled && !Session.instance().loggedIn; }

  /** Until this finishes, <main> shows the loading skeleton (js/loading-skeleton.js). */
  async start() {
    try {
      await League.instance().load();
      await TeamThemes.instance().load();
    } catch (e) {
      this.main.replaceChildren(el("p", { class: "state error" },
        `Couldn't load the league data (${e.message}). Try reloading the page.`));
      document.getElementById("updated").textContent = "";
      document.body.classList.remove("locked");  // the skeleton may have assumed the login screen
      return;
    } finally {
      // The loading skeleton is replaced by the page, the login screen or the error.
      this.main.removeAttribute("aria-busy");
    }
    // The loading skeleton draws this many rows next time (js/loading-skeleton.js).
    try { localStorage.setItem("nbafantasy.teams", String(League.instance().teamNames.length)); } catch { /* storage unavailable */ }
    this.renderHeader();
    this.router.start();
    this.refresh();
    // A saved login may have been revoked (e.g. the league password changed).
    const session = Session.instance();
    if (session.loggedIn) session.check().then(() => { if (!session.loggedIn) this.refresh(); });
  }

  /** Redraw after logging in or out, or a theme change: the login screen, or the current page. */
  refresh() {
    const locked = this.locked;
    document.body.classList.toggle("locked", locked);
    this.account.render();
    if (locked) this.gate.render();
    else this.router.show();
  }

  renderHeader() {
    const league = League.instance();
    document.getElementById("league-title").textContent = league.title;
    const when = new Date(league.data.generated_at);
    // League time (New York) for everyone, so the header and footer show the same time.
    const eastern = (opts) => when.toLocaleString("en-US", {
      timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...opts,
    });
    const stamp = isNaN(when) ? "" : eastern();
    document.getElementById("updated").textContent =
      `${Format.season(league.data.season_year)} season · Updated ${stamp}`;
    // generated_at only moves when the data changed, so this is when the numbers last changed
    // (updates that find nothing new keep it). "EST" in winter, "EDT" in summer.
    const footer = document.getElementById("footer-updated");
    if (footer && !isNaN(when)) {
      footer.textContent = "Last updated " + eastern({ timeZoneName: "short" });
      footer.hidden = false;
    }
  }
}
