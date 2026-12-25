/*
 * The loading skeleton: gray blocks in the shape of the page being opened, drawn into <main> while
 * the league data loads. A classic script (not a module), loaded right after <main> in index.html,
 * so it runs before the page is first painted. The real page, the login screen or an error
 * replaces it (App.start).
 *
 * It picks the shape the way the Router picks a page (#/season, #/weekly, #/projections, #/gm, #/team,
 * #/schedule, #/charts, #/help; anything else is Season), and draws the login card instead while login is
 * required and nobody is logged in. It uses the pages' own layout classes (.page-head, .matchups,
 * .team-summary, .schedule-days, .help-layout, ...) so the blocks sit where the content will.
 */
class LoadingSkeleton {
  /** Last visit's team count, saved by App (localStorage "nbafantasy.teams"); a guess before that. */
  static DEFAULT_TEAMS = 8;
  static ROSTER_ROWS = 13;
  static NBA_TEAMS = 30;
  static PAGES = ["season", "weekly", "projections", "gm", "team", "schedule", "charts", "help"];

  constructor(main) {
    this.main = main;
    this.teams = LoadingSkeleton.stored("nbafantasy.teams", Number) || LoadingSkeleton.DEFAULT_TEAMS;
  }

  static stored(key, parse = String, storage = localStorage) {
    try { const v = storage.getItem(key); return v == null ? null : parse(v); } catch { return null; }
  }

  /** "#/team/Bench%20Mob" → "team", as Router.parse does. */
  static route(hash) {
    const name = hash.replace(/^#\/?/, "").split("/")[0];
    return LoadingSkeleton.PAGES.includes(name) ? name : "season";
  }

  /** Whether the login screen will show: login is set up and no unexpired session is saved (see Session). */
  static get locked() {
    if (!document.querySelector('meta[name="nbafantasy-api"]')?.content.trim()) return false;
    for (const storage of [localStorage, sessionStorage]) {
      const token = LoadingSkeleton.stored("nbafantasy.session", String, storage);
      try {
        const body = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
        const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0))));
        if (payload.team && payload.exp * 1000 > Date.now()) return false;
      } catch { /* no token, or not readable */ }
    }
    return true;
  }

  show() {
    const locked = LoadingSkeleton.locked;
    const route = LoadingSkeleton.route(location.hash);
    document.body.classList.toggle("locked", locked);
    if (!locked && route !== "help") {
      const tab = document.querySelector(`.tabs a[data-route="${route}"]`);
      if (tab) tab.setAttribute("aria-current", "page");
    }
    const page = this.div("skeleton-page", locked ? this.login() : this[route]());
    page.setAttribute("aria-hidden", "true");  // screen readers hear the "Loading" status instead
    this.main.prepend(page);
  }

  // ---- building blocks ----

  el(tag, cls, ...children) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.append(...children.flat());
    return node;
  }

  div(cls, ...children) { return this.el("div", cls, ...children); }

  /** One gray block; width in px (or any CSS length), optional extra classes. */
  bar(width, cls = "") {
    const node = this.el("span", ("skeleton " + cls).trim());
    if (width != null) node.style.width = typeof width === "number" ? width + "px" : width;
    return node;
  }

  /** A page title, its subtitle, and switches on the right (they wrap under a long subtitle). */
  head(title, subtitle, ...controls) {
    return this.div("page-head",
      this.div("", this.bar(title, "skeleton-title"), subtitle ? this.bar(subtitle, "skeleton-text") : []),
      controls.length ? this.div("controls", controls) : []);
  }

  pill(width) { return this.bar(width, "skeleton-pill"); }

  /** A table card: optional group header row, column header row, and rows of a name plus cells. */
  table(rows, { groups = true, name = 150 } = {}) {
    const row = (cls = "") => this.div(("skeleton-row " + cls).trim(),
      this.bar(name, "skeleton-name"), this.bar(null, "skeleton-cells"));
    return this.div("table-card skeleton-table",
      groups ? this.div("skeleton-row skeleton-groups", this.bar(null, "skeleton-group-cells")) : [],
      row("skeleton-head"),
      Array.from({ length: rows }, () => row()));
  }

  sectionTitle(width) { return this.bar(width, "skeleton-section-title"); }

  note(width) { return this.bar(width, "skeleton-note"); }

  // ---- one per page ----

  season() {
    return [
      this.head(230, 700, this.pill(190), this.pill(220), this.pill(116)),
      this.table(this.teams),
    ];
  }

  weekly() {
    const side = () => this.div("skeleton-matchup-side", this.bar(130), this.bar(64));
    const cards = Array.from({ length: Math.ceil(this.teams / 2) }, () =>
      this.div("matchup", side(), side(), this.bar(null, "skeleton-chance")));
    return [
      this.head(150, 320, this.pill(150)),
      this.div("matchups", cards),
      this.div("page-head skeleton-gap", this.div("", this.sectionTitle(230), this.bar(330, "skeleton-text")),
        this.div("controls", this.pill(116))),
      this.table(this.teams),
    ];
  }

  projections() {
    const side = () => this.div("skeleton-matchup-side", this.bar(130), this.bar(64));
    const cards = Array.from({ length: Math.ceil(this.teams / 2) }, () =>
      this.div("matchup projection-matchup", side(), side(), this.bar(null, "skeleton-chance"),
        this.bar(120, "skeleton-label"), this.div("skeleton-projection-cats", Array.from({ length: 9 }, () => this.bar(62)))));
    return [
      this.head(190, 460),
      this.sectionTitle(260), this.note(700), this.table(this.teams),
      this.sectionTitle(260), this.note(620), this.div("projection-matchups", cards),
      this.sectionTitle(210), this.note(700), this.table(this.teams, { groups: false }),
    ];
  }

  gm() {
    const card = () => this.div("gm-card skeleton-gm-card",
      this.bar(70, "skeleton-label"), this.bar(160), this.bar(120, "skeleton-text"),
      this.bar(160), this.bar(120, "skeleton-text"), this.div("skeleton-gm-tags", [60, 70, 55].map(w => this.bar(w))));
    return [
      this.head(70, 300, this.pill(180)), this.note(760),
      this.sectionTitle(250), this.note(720),
      this.div("gm-needs", Array.from({ length: 4 }, () => this.div("gm-need", this.bar(45), this.bar(80)))),
      this.div("gm-grid", Array.from({ length: 4 }, card)),
      this.sectionTitle(230), this.note(720),
      this.div("gm-needs", Array.from({ length: 4 }, () => this.div("gm-need", this.bar(45), this.bar(80)))),
      this.div("gm-grid", Array.from({ length: 4 }, card)),
    ];
  }

  team() {
    const tile = () => this.div("stat-tile", this.bar(80, "skeleton-label"), this.bar(70, "skeleton-value"));
    const chip = cls => this.div("rank-chip skeleton skeleton-chip" + (cls ? " " + cls : ""));
    const widths = [110, 80, 120, 70, 190, 160, 100, 130, 90, 140, 115, 95];
    return [
      this.div("team-picker skeleton-team-picker",
        Array.from({ length: this.teams }, (_, i) => this.bar(widths[i % widths.length], "skeleton-chip-link"))),
      this.div("page-head skeleton-team-head", this.div("", this.bar(220, "skeleton-title"), this.bar(340, "skeleton-text"))),
      this.div("team-summary", Array.from({ length: 6 }, tile)),
      this.div("rank-chips", Array.from({ length: 9 }, () => chip())),
      this.div("position-counts", this.bar(140, "skeleton-label"),
        this.div("rank-chips", Array.from({ length: 5 }, () => chip("tall")))),
      this.sectionTitle(130),
      this.note(560),
      this.bar(90, "skeleton-label"),
      this.div("leader-grid", Array.from({ length: 6 }, () => this.div("leader-card",
        this.bar(58, "skeleton-label"), this.bar(34), this.bar(110)))),
      this.div("leader-period-head", this.bar(100, "skeleton-label"), this.pill(116)),
      this.div("leader-grid", Array.from({ length: 6 }, () => this.div("leader-card",
        this.bar(58, "skeleton-label"), this.bar(34), this.bar(110)))),
      this.div("controls roster-controls", this.bar(90, "skeleton-label"), this.pill(136)),
      this.note(560),
      this.table(LoadingSkeleton.ROSTER_ROWS, { name: 190 }),
    ];
  }

  schedule() {
    const view = LoadingSkeleton.stored("nbafantasy.scheduleView") || "games";
    const controls = this.div("controls schedule-controls",
      this.pill(190), this.bar(110, "skeleton-label"),
      view !== "season" ? [this.pill(110), this.bar(100, "skeleton-label")] : []);
    const games = [5, 2, 6, 3, 6, 4, 5];  // cards per day: an uneven week, like a real one
    const days = () => this.div("schedule-days", games.map(n => this.div("schedule-day",
      this.div("skeleton-day-head", this.bar(64), this.bar(48, "skeleton-label")),
      Array.from({ length: n }, () => this.div("game-card skeleton-game",
        this.bar(56), this.bar(40, "skeleton-label"), this.bar(56))))));
    return [
      this.head(180, 330),
      controls,
      this.note(520),
      view === "games" ? days() : this.table(LoadingSkeleton.NBA_TEAMS, { name: 90 }),
    ];
  }

  charts() {
    const chart = () => this.div("chart skeleton-chart",
      this.div("skeleton-legend", Array.from({ length: Math.min(this.teams, 8) }, () => this.bar(96))),
      this.div("skeleton-plot"),
      this.div("skeleton-axis", Array.from({ length: 8 }, () => this.bar(32))));
    const section = (title, control) => this.div("chart-section",
      this.div("chart-section-head", this.sectionTitle(title), control || []),
      this.note(440), chart());
    return [this.head(140, 220), section(170), section(90, this.pill(96))];
  }

  help() {
    const item = lines => [this.bar(110, "skeleton-term"), ...lines.map(w => this.bar(w, "skeleton-line"))];
    const section = items => this.div("help-section",
      this.sectionTitle(230), this.note(260),
      this.div("skeleton-dl", items.map(lines => this.div("skeleton-dl-item", item(lines)))));
    return [
      this.head(90, 260),
      this.div("help-layout",
        this.div("help-toc skeleton-toc", this.bar(80, "skeleton-label"),
          this.div("skeleton-toc-links", [130, 70, 70, 60, 80, 70, 110, 150].map(w => this.bar(w)))),
        this.div("help", section([["96%", "18%"], ["90%"], ["88%"], ["70%"], ["75%"]]),
          section([["92%", "30%"], ["94%", "40%"], ["60%"]]))),
    ];
  }

  login() {
    const field = () => [this.bar(80, "skeleton-label"), this.div("skeleton-input"), this.bar("70%", "skeleton-note")];
    return [this.el("section", "login-gate", this.div("login-card",
      this.bar(260, "skeleton-title"), this.bar(220, "skeleton-text"),
      field(), field(), this.bar(200, "skeleton-note skeleton-check"), this.div("skeleton skeleton-button")))];
  }
}

new LoadingSkeleton(document.getElementById("main")).show();
