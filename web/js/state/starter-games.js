import { NbaSchedule } from "./nba-schedule.js";

/** How many NBA games a team's starters get in the week in progress, counted as ESPN does: the games
 *  played in a starting slot so far (league.json "starter_games": each finished day's lineup, so a
 *  player dropped since still counts for the days he started, and a game on the Bench or IR doesn't),
 *  against the whole week's games in the daily starting lineups currently saved on ESPN. If ESPN
 *  does not return every saved lineup, the denominator falls back to played plus an estimate of the
 *  games left from the current roster.
 *  Today counts as games are played: a starter who has played today (league.json
 *  "starter_games.today", from each update) counts as played, and today's games left are the games
 *  of players who haven't played yet and whose game isn't over, in the slots still open. Older
 *  league.json files without "starter_games" fall back to the current starters' games played. */
export class StarterGames {
  static NOT_STARTING = ["Bench", "IR"];
  // Which positions each lineup slot takes; UTIL takes anyone.
  static SLOT_POSITIONS = { G: ["PG", "SG"], F: ["SF", "PF"], UTIL: null };
  // A game is taken as over this long after it starts (NBA games run about 2½ hours). Until then a
  // starter who hasn't played yet (not checked in, or the next update hasn't seen it) still counts as left.
  static GAME_MS = 3 * 60 * 60 * 1000;

  /** league: League; today: "2026-12-03" in New York; now: the time, to tell which games are over. */
  constructor(league, today = NbaSchedule.nyDate(new Date()), now = new Date()) {
    this.league = league;
    this.today = today;
    this.now = now;
    this.schedule = new NbaSchedule(league.data);
    const live = league.liveWeek;
    this.week = this.schedule.weeks.find(w => live && w.number === live.number)
      ?? this.schedule.weeks[this.schedule.currentWeekIndex(today)];
    this.slots = this.#lineupSlots();
  }

  /** The league's starting slots (["PG", "SG", ..., "UTIL", "UTIL"]): the most any team has filled now. */
  #lineupSlots() {
    let best = [];
    for (const name of this.league.teamNames) {
      const slots = this.league.roster(name).map(p => p.slot).filter(s => !StarterGames.NOT_STARTING.includes(s));
      if (slots.length > best.length) best = slots;
    }
    return best;
  }

  /** Whether a player with these positions ("PG, SG") can play in a slot ("SG", "G", "PF/C", "UTIL"). */
  static fits(slot, positions) {
    const pos = (positions || "").split(",").map(s => s.trim()).filter(Boolean);
    const allowed = slot.split("/").flatMap(s => (s in StarterGames.SLOT_POSITIONS ? StarterGames.SLOT_POSITIONS[s] : [s]));
    return allowed.includes(null) || pos.some(p => allowed.includes(p));
  }

  /** The most of these players who can start at once in these slots (a matching of players to slots). */
  startable(players, slots = this.slots) {
    const slotOf = new Array(slots.length).fill(-1);  // slot -> player index
    const place = (i, seen) => {
      for (let s = 0; s < slots.length; s++) {
        if (seen.has(s) || !StarterGames.fits(slots[s], players[i].positions)) continue;
        seen.add(s);
        if (slotOf[s] === -1 || place(slotOf[s], seen)) { slotOf[s] = i; return true; }
      }
      return false;
    };
    let n = 0;
    players.forEach((_, i) => { if (place(i, new Set())) n++; });
    return n;
  }

  /** The lineup slots still open today: the league's slots less those today's starters have played in. */
  openSlots(used) {
    const open = [...this.slots];
    for (const slot of used) {
      const i = open.indexOf(slot);
      if (i !== -1) open.splice(i, 1);
    }
    return open;
  }

  /** Whether a game is over (a game with only its day set is over when the day is). */
  over(game, day) {
    return game.tbd ? day < this.today : new Date(game.start).getTime() + StarterGames.GAME_MS <= this.now.getTime();
  }

  /** The whole week's games in ESPN's saved starting lineups, or null if any day is unavailable. */
  scheduledTotal(team) {
    const sg = this.league.data.starter_games;
    if (!sg || sg.week !== this.week?.number) return null;
    const counts = this.schedule.days(this.week).map(day => sg.scheduled?.[day]?.[team]);
    return counts.length && counts.every(Number.isFinite) ? counts.reduce((sum, n) => sum + n, 0) : null;
  }

  /** { played, left, total, byDay } for a team this week, or null without a schedule. played: games
   *  in a starting slot on finished days, plus today's so far; left: the most games the roster (IR
   *  left out) can start from the first day not counted yet (normally today) on, preferring the saved
   *  daily lineups; total: the saved full-week schedule when every day is available, else played +
   *  left. byDay is false for older files (estimated). */
  count(team) {
    if (!this.schedule.available || !this.week) return null;
    const roster = this.league.roster(team);
    const sg = this.league.data.starter_games;
    let played, from = this.today, live = null;
    const byDay = !!(sg && sg.week === this.week.number && sg.days);
    if (byDay) {
      const days = Object.keys(sg.days).sort();
      played = days.reduce((sum, d) => sum + (sg.days[d][team] ?? 0), 0);
      // Normally the last counted day is yesterday. Just after midnight ESPN may not have closed
      // yesterday yet: its games then count with the games left.
      if (days.length) from = [this.today, NbaSchedule.addDays(days[days.length - 1], 1)].sort()[0];
      // The day in progress (ESPN's, normally today): its games played so far count as played.
      const t = sg.today;
      if (t && t.day >= from && !(t.day in sg.days)) {
        live = t;
        played += (t.played?.[team] ?? []).length;
      }
    } else {
      const starters = roster.filter(p => !StarterGames.NOT_STARTING.includes(p.slot));
      played = starters.reduce((sum, p) => sum + (p.weeks?.[this.week.number]?.games ?? 0), 0);
    }
    const available = roster.filter(p => p.slot !== "IR");
    const scheduled = byDay ? (sg.scheduled || {}) : {};
    const left = this.schedule.days(this.week).filter(d => d >= from).reduce((sum, d) => {
      const saved = scheduled[d]?.[team];
      if (Number.isFinite(saved)) {
        const alreadyPlayed = d === live?.day ? (live.played?.[team] ?? []).length : 0;
        return sum + Math.max(0, saved - alreadyPlayed);
      }
      const playing = available.filter(p => this.schedule.teamOn(p.nba_team, d));
      if (d !== live?.day) return sum + this.startable(playing);
      // The day in progress: players who haven't played yet and whose game isn't over, in the slots
      // no starter has played in.
      const done = live.played?.[team] ?? [];
      const playedNames = new Set(done.map(p => p.name));
      const toPlay = playing.filter(p => !playedNames.has(p.name) && !this.over(this.schedule.teamOn(p.nba_team, d).game, d));
      return sum + this.startable(toPlay, this.openSlots(done.map(p => p.slot)));
    }, 0);
    return { played, left, total: this.scheduledTotal(team) ?? played + left, byDay };
  }
}
