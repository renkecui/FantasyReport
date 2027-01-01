import { NbaSchedule } from "./nba-schedule.js";

/** The league data (league.json) and lookups on it. Singleton: use League.instance(). */
export class League {
  static #instance = null;
  static #schedules = new WeakMap();  // league.json data -> its NbaSchedule
  // Where the league data comes from (published next to the page by the daily run).
  static DATA_URL = "league.json";
  // Must match LeagueJson.SCHEMA_VERSION in nbafantasy/website/league_json.py (a test checks it).
  static SCHEMA_VERSION = 5;

  static instance() { return (League.#instance ??= new League()); }

  constructor() {
    if (League.#instance) throw new Error("League is a singleton; use League.instance()");
    this.data = null;
  }

  async load() {
    this.data = await League.fetchData();
    if (this.data.schema_version !== League.SCHEMA_VERSION) {
      console.warn(`league.json schema ${this.data.schema_version}, page expects ${League.SCHEMA_VERSION}`);
    }
    return this;
  }

  /** The published league.json, asking the server for its latest copy. */
  static async fetchData() {
    const res = await fetch(League.DATA_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  get title() { return this.data.title; }
  get teamNames() { return this.data.teams.map(t => t.name); }
  /** Team names in draft order (first-round picks); ESPN order before the draft or in older files. */
  get draftOrder() {
    const order = this.data.draft_order || [];
    return order.length === this.teamNames.length ? order : this.teamNames;
  }
  /** Current ESPN standings order, including the league's configured tiebreakers. */
  get standings() {
    const order = this.data.standings || [];
    const valid = order.length === this.teamNames.length && new Set(order).size === order.length
      && order.every(t => this.teamNames.includes(t));
    if (valid) return order;
    // Older league.json files: preserve the former wins/category-margin behavior as a fallback.
    return [...this.season].sort((a, b) => League.standing(b) - League.standing(a)).map(r => r.team);
  }
  get categories() { return this.data.categories; }
  get lowerIsBetter() { return this.data.lower_is_better || []; }
  get season() { return this.data.season; }
  /** Weeks up to the current one: a week after the one in progress isn't shown. */
  get weeks() {
    const all = this.data.weeks;
    const live = all.findIndex(w => !w.final);
    return live === -1 ? all : all.slice(0, live + 1);
  }

  /** The week in progress, or undefined when every week is final. */
  get liveWeek() { return this.weeks.find(w => !w.final); }
  get finishedWeekCount() { return this.weeks.filter(w => w.final).length; }

  /** Season totals with or without the week in progress (older league.json files only have "with"). */
  seasonRows(includeCurrentWeek) {
    return includeCurrentWeek || !this.data.season_completed ? this.data.season : this.data.season_completed;
  }

  roster(name) { return this.data.rosters[name] || []; }

  /** The fantasy team currently rostering a player, or null when the player is a free agent. */
  playerTeam(playerName) {
    return this.teamNames.find(team => this.roster(team).some(player => player.name === playerName)) || null;
  }

  /** Players whose stats counted for `name` in a week. */
  teamPlayers(name, week) { return week?.players?.[name] || []; }

  /** The season's NBA games. Built once per loaded league.json. */
  get schedule() {
    if (!League.#schedules.has(this.data)) League.#schedules.set(this.data, new NbaSchedule(this.data));
    return League.#schedules.get(this.data);
  }

  seasonRow(name) { return this.data.season.find(r => r.team === name); }

  /** Approximate standings for older data and historical charts, where ESPN gives no weekly seed. */
  static standing(r) { return (r.wins + 0.5 * r.ties) * 10000 + (r.cat_wins - r.cat_losses); }

  place(row) {
    const index = this.standings.indexOf(row.team);
    return index < 0 ? this.teamNames.length : index + 1;
  }

  /** One team's matchup in every week. */
  history(name) {
    return this.weeks.flatMap(w => {
      const r = w.rows.find(x => x.team === name);
      return r ? [{ ...r, week: w.number, of: w.rows.length }] : [];
    });
  }
}
