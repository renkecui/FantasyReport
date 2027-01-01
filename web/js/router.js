import { ChartsPage } from "./pages/charts-page.js";
import { HelpPage } from "./pages/help-page.js";
import { GmPage } from "./pages/gm-page.js";
import { ProjectionsPage } from "./pages/projections-page.js";
import { SchedulePage } from "./pages/schedule-page.js";
import { SeasonPage } from "./pages/season-page.js";
import { TeamPage } from "./pages/team-page.js";
import { WeeklyPage } from "./pages/weekly-page.js";
import { League } from "./state/league.js";
import { Dom } from "./util/dom.js";

/** Maps the address hash (#/season, #/weekly/<n>, #/projections/<n>, #/gm/<team>, #/team/<name>,
 *  #/schedule/<n>, #/charts, #/help) to a page and draws it. */
export class Router {
  static PAGES = { season: SeasonPage, weekly: WeeklyPage, projections: ProjectionsPage, gm: GmPage, team: TeamPage,
    schedule: SchedulePage, charts: ChartsPage, help: HelpPage };
  static DEFAULT = "season";

  /** blocked(): true while the viewer has to log in, so links and the back button show no page;
   *  onBlocked() is called instead (the login may have expired while the page was open). */
  constructor(main, nav, blocked = () => false, onBlocked = () => {}) {
    this.main = main;
    this.nav = nav;
    this.blocked = blocked;
    this.onBlocked = onBlocked;
    this.page = null;
  }

  /** Follow link clicks and the back button from now on (the caller draws the first page). */
  start() {
    window.addEventListener("hashchange", () => {
      Dom.closeDialogs();  // a dialog belongs to the page it was opened on
      this.show();
      window.scrollTo(0, 0);
    });
  }

  /** "#/team/Bench%20Mob" → { name: "team", param: "Bench Mob" } */
  static parse(hash) {
    const parts = hash.replace(/^#\/?/, "").split("/");
    const name = parts[0] in Router.PAGES ? parts[0] : Router.DEFAULT;
    const raw = parts.slice(1).join("/");
    try { return { name, param: decodeURIComponent(raw) }; } catch { return { name, param: raw }; }
  }

  /** redraw: true when the same address is drawn again (new data, a theme change), so the page can
   *  keep what the viewer picked on it. */
  show({ redraw = false } = {}) {
    if (this.blocked()) return this.onBlocked();
    const { name, param } = Router.parse(location.hash);
    let active = null;
    for (const a of this.nav.querySelectorAll("a")) {
      const current = a.dataset.route === name;
      a.setAttribute("aria-current", current ? "page" : "false");
      if (current) active = a;
    }
    // On phones the six tabs scroll sideways; keep the selected page's full label visible.
    requestAnimationFrame(() => active?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    const PageClass = Router.PAGES[name];
    const samePage = this.page instanceof PageClass;
    const previous = redraw && samePage ? this.page : null;
    const page = this.page = new PageClass(param, previous);
    const draw = () => this.main.replaceChildren(...page.render().filter(Boolean));
    // The week arrows go to another address of the same page: keep keyboard focus on them.
    if (samePage) Dom.keepFocus(this.main, draw);
    else draw();
    document.title = `${page.title} · ${League.instance().title}`;
  }
}
