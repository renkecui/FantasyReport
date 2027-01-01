import { Page } from "./page.js";
import { Dom } from "../util/dom.js";

const el = Dom.el;

/** #/help: what each page shows and how its switches work. Linked from the footer. A contents
 *  sidebar jumps between the sections and marks the one in view; #/help/<section> opens at one. */
export class HelpPage extends Page {
  get title() { return "Help"; }

  /** The help text: [heading, intro, [[term, explanation], ...]]. A link is ["#/season", "Season"]. */
  static SECTIONS = [
    ["Reading the tables", "Every page uses the same conventions.", [
      ["Colors", "Category cells are tinted by rank: green is the best in the league, red the worst. For TO (turnovers), fewer is better."],
      ["Ranks", "1 = best. Tied teams share the better rank, so two teams tied for 2nd are both 2nd and the next team is 4th."],
      ["Sorting", "Click any column heading to sort; click again to reverse. Use Reset beside the active heading to restore the table's original order. Each table remembers its sort while the page is open."],
      ["Stats / Ranks", "This switch shows each category's value or its rank. The colors are the same either way."],
      ["Your team", "Your team's rows are tinted with its color, and its matchup card has a colored border."],
      ["Results", "W, L and T are finished matchups; Live is a week in progress. A * after a result means the categories were tied and the league tiebreaker decided it."],
    ]],
    [["#/season", "Season"], "Standings and season stats for every team.", [
      ["Record", "Matchup wins and losses from finished weeks. The default order follows ESPN's standings and league tiebreakers, including head-to-head record. Category wins, losses and ties, and the stats, include the week in progress unless you exclude it."],
      ["Total / Per week", "Season totals, or averages per week played, which is fairer to a team that had a bye. FG% and FT% are always the average of the weekly percentages."],
      ["Include / Exclude", "While a week is in progress, choose whether its stats count in the season table. Season stat leaders and best performances always include the current week, regardless of the table switches."],
      ["Season stat leaders", "The players with the most PTS, REB, AST, STL, BLK, 3PM and TO credited across the whole league, always including the current week so far. TO shows the most turnovers, not the fewest. Percentages are left out and tied leaders are both shown. The table switches do not affect these totals."],
      ["Season-best performances", "The highest single-game PTS, REB, AST, STL, BLK, 3PM and TO performances credited across the league, with the fantasy team and week, always including the current week so far. TO shows the most turnovers in one game. A tie between two or more players starts collapsed behind its tie count; select it to see the players. The table switches do not affect these records."],
      ["Avg rank", "The average of a team's 9 league ranks; Overall ranks the teams by it."],
      ["Team column", "Click the Team heading to go back to draft order."],
    ]],
    [["#/weekly", "Weekly"], "One week's matchups. Pick the week with the arrows or the drop-down; the week in progress is marked Live.", [
      ["Matchup cards", "Each matchup's category score (wins-losses-ties). The winner of a finished matchup is in bold."],
      ["Win chance", "During the week in progress, each card shows both teams' chance to win, with a bar in their colors, and the table has a Win % column whose values link to Projections. It starts from the score so far and plays out the rest of the week 10,000 times, using each player's season averages and the NBA games they have left. Injured and out players sit, and day-to-day players count less. It's an estimate, refreshed with every update; by the last game it's 0% or 100% (50% if the categories end up tied)."],
      ["Weekly stat leaders", "The players with the most PTS, REB, AST, STL, BLK, 3PM and TO credited across the whole league in the selected week. TO shows the most turnovers, not the fewest. Percentages are left out, and tied leaders are both shown."],
      ["Week-best performances", "The highest single-game PTS, REB, AST, STL, BLK, 3PM and TO performances credited across the league in the selected week, with each player's fantasy team. TO shows the most turnovers in one game. A tie between two or more players starts collapsed behind its tie count; select it to see the players."],
      ["Category breakdown", "Every team's stats that week, ranked against all teams, not only its opponent. Tied teams share the better rank. Avg rank is a team's average over the 9 categories, and Overall ranks the teams by it."],
    ]],
    [["#/projections", "Projections"], "Pick a week with the dropdown or arrows to see live estimates or completed matchup results, alongside the current season outlook.", [
      ["Previous weeks", "Finished weeks show final stats and matchup results: the winner is 100% and the loser 0%, including ESPN's tiebreaker. An actual tied matchup or category shows 50% each. Stat comparisons use only completed weeks before the selected week; Week 1 has no prior average. Historical starter-game counts are omitted because saved daily lineup schedules are retained only for the current week. The regular-season finish and playoff bracket always use the latest data."],
      ["Projected stats", "Each team's expected final stats this week: totals already recorded plus season-average production from NBA games that are not over. A game being played contributes the estimated share still to go, based on its start time. For every remaining day, available players on the current roster fill the active slots, highest season minutes first. This estimate does not use ESPN's saved future lineups. The second line compares the projection with that team's average completed week."],
      ["Matchup win likelihood", "The same 10,000 rest-of-week simulations used on Weekly, expanded to show each team's overall chance and its chance to win every category. GP is starter games used so far / games scheduled in the starting lineups currently saved on ESPN for the whole week; OUT/DNP games count as used after tip-off. If any day's saved lineup is unavailable, the remaining games are estimated from the current roster."],
      ["Regular-season finish", "The share of 10,000 rest-of-season simulations in which a team earns a first-round bye by finishing as a top-two seed, the share in which it finishes last, and its average finishing place. When every team makes the playoffs, the uninformative playoff share is left out. The live week uses its matchup forecast; future matchups use completed matchup and category performance. Equal simulated records use head-to-head results first, then category strength and current ESPN order."],
      ["Projected playoff bracket", "The six projected seeds ordered by average simulated finish. Seeds 1 and 2 receive first-round byes; seeds 3–6 play a one-week opening round, followed by two-week semifinals and a two-week final. The bracket shows each team's projected path, not the winner of future playoff matchups."],
      ["Estimates", "Projections are probabilities, not guarantees. Injuries, lineup changes, adds and drops, and future performance will move them whenever the site refreshes."],
    ]],
    [["#/gm", "GM"], "Roster-move ideas for any team. Pick the team from the drop-down at the top.", [
      ["Waiver recommendations", "Short-term add/drop options for the live matchup. Adds compare the team's projected final categories with its opponent, emphasize categories a move can still swing, and count only NBA games that have not tipped off. Drops are restricted to the expendable bottom of the roster using contextual player rank, ESPN roster percentage, playing time and production, how long the player has contributed to the team, and whether he was drafted. A short schedule advantage cannot justify dropping a core player. Injured and suspended free agents are left out."],
      ["Trade recommendations", "Three one-for-one and three 1-for-2 long-term fits when enough fair options qualify. They combine completed-season category needs with contextual player ranks based on all-category value, playing time, and broad production. In every uneven deal the lone player must be the highest-ranked player, and the second player is discounted for the extra roster spot. Deals that also help the other team rank higher."],
      ["Player details", "Player headshots and the move itself stay visible on each card. Select Details for the matchup or season-long reasoning behind that recommendation."],
      ["Before making a move", "The GM page is a statistical starting point. It does not know private trade preferences and cannot enforce ESPN roster locks, acquisition limits, position limits, recent news, or league approval rules; check those in ESPN first."],
    ]],
    [["#/team", "Teams"], "One team in detail. Pick a team from the row of names at the top.", [
      ["Tiles", "Record, standing, category record, average league rank, and how many players are injured or out."],
      ["Starter games", "Games this week: starter games used so far / games scheduled in the starting lineups currently saved on ESPN for every day of the matchup. A game moves into the first number when that player's NBA game begins; OUT/DNP players count when saved in an active slot, while Bench and IR do not. The schedule total reflects manual daily lineup changes. If ESPN does not return a saved lineup for every day, games left are estimated from the players who can fill your starting slots."],
      ["Category ranks", "The team's league rank in each category; hover for the value."],
      ["Players per position", "How many players (IR left out) can play each position, with the league average under each; hover to see who."],
      ["Team stat leaders", "Players whose stats counted for this fantasy team in each week. Season totals and the week selected from the dropdown show PTS, REB, AST, STL, BLK, 3PM and TO; TO shows the most turnovers, not the fewest. Percentages are left out. The latest week opens by default, the live week is included so far, and tied leaders are both shown."],
      ["Best performances", "The team's highest single-game PTS, REB, AST, STL, BLK, 3PM and TO lines for the season and for one selected week; TO is the most turnovers in one game. This record-style panel starts collapsed; select it to show or hide the records. It is separate from Stat leaders because it shows one-game peaks rather than cumulative totals."],
      ["Roster", "Season per-game averages, or one week's games (per game or totals) with the Player stats switch. After each name is today's NBA game: the opponent (@ = away) and tip-off time in Eastern time, or - for no game. Stats are colored from best (green) to worst (red) within the team; for TO, fewest is best. A week's numbers count every game the player had that week, even for another fantasy team."],
      ["Matchups", "The team's result, category score and weekly rank in every week."],
    ]],
    [["#/schedule", "Schedule"], "The NBA schedule by fantasy week (Monday to Sunday). Pick the week at the top.", [
      ["Games", "Every NBA game that week, day by day, with tip-off times in Eastern time."],
      ["Table", "Each NBA team's opponent on each day (@ = away) and its number of games that week (and games left, for the week in progress). Turn Analyze on to sort it, for example to find teams with the most games left."],
      ["Season", "How many games each NBA team plays in every fantasy week. Click a week to sort by it."],
      ["Colors", "Each number of games has its own color, so busy and light weeks stand out."],
    ]],
    [["#/charts", "Charts"], "Season trends, finished weeks only, one line per team in its color.", [
      ["Standings", "Each team's place after every week, by matchup record, then category wins minus losses."],
      ["Stats", "Pick from the drop-down. Overall is each week's rank by average rank across the 9 categories (1 = best); a category shows its weekly value (for TO, fewer is better)."],
      ["Reading a week", "Move the mouse over the chart, tap it, or focus it and use the arrow keys. The list under the chart shows every team that week."],
      ["Highlighting a team", "Click a team in the legend to highlight its line; click it again to stop."],
      ["Show as table", "The same numbers as a table."],
    ]],
    ["Your account", null, [
      ["Logging in", "Your username is your fantasy team's name, as on ESPN (any capitals). The password is your team's own password from the commissioner, or the league password if your team doesn't have one yet. Tick Remember me to stay logged in on this device: it lasts 30 days and renews itself while you keep using the site."],
      ["Team theme", "Tap your team's name at the top right (on a phone, under the page tabs) and choose Team theme… to pick a color no other team has. Everyone sees your team in that color, in a lighter version in light mode and a darker one in dark mode."],
      ["Light and dark mode", "The site follows your device's setting and switches by itself when that changes."],
      ["Log out / switch team", "In the same menu. It brings back the login screen, where you can log in as another team."],
    ]],
    ["Where the data comes from", null, [
      ["ESPN", "Everything comes from the league on ESPN Fantasy and is checked every 10 minutes from 9 AM to 2:30 AM Eastern. The time at the top and in the footer is when the numbers last changed."],
      ["Stat corrections", "The first update each day reads the whole season again, so ESPN's stat corrections show up by the next morning."],
      ["Missing something?", "If ESPN doesn't send part of the data (such as the NBA schedule or weekly player stats), the site still updates and that part is left out until the next update."],
    ]],
  ];

  static heading(h) {
    return Array.isArray(h) ? el("a", { href: h[0] }, h[1]) : h;
  }

  /** "Reading the tables" → "reading-the-tables"; a page section by its page's name. */
  static id(h) { return (Array.isArray(h) ? h[1] : h).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }

  static label(h) { return Array.isArray(h) ? h[1] : h; }

  /** Scroll to a section and put it in the address (without redrawing the page). */
  static jump(id, e) {
    const target = document.getElementById("help-" + id);
    if (!target) return;
    e?.preventDefault();
    history.replaceState(null, "", "#/help/" + id);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    target.querySelector("h3")?.focus({ preventScroll: true });
  }

  contents() {
    return el("nav", { class: "help-toc", "aria-label": "Help contents" },
      el("div", { class: "help-toc-title" }, "Contents"),
      el("ol", {}, HelpPage.SECTIONS.map(([heading]) => {
        const id = HelpPage.id(heading);
        return el("li", {}, el("a", { href: "#/help/" + id, "data-section": id, onclick: e => HelpPage.jump(id, e) },
          HelpPage.label(heading)));
      })));
  }

  /** Mark the contents entry of the section at the top of the screen. */
  watch(toc, sections) {
    const mark = id => toc.querySelectorAll("a").forEach(a => {
      if (a.dataset.section === id) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
    const update = () => {
      if (!toc.isConnected) { removeEventListener("scroll", update); return; }  // the page changed
      // The last section whose top has passed a line a quarter of the way down the screen.
      const line = innerHeight / 4;
      let current = sections[0];
      for (const s of sections) if (s.getBoundingClientRect().top <= line) current = s;
      // At the bottom of the page the last sections can't reach that line: mark the last one.
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) current = sections[sections.length - 1];
      mark(current.dataset.section);
    };
    addEventListener("scroll", update, { passive: true });
    requestAnimationFrame(update);
  }

  render() {
    const sections = HelpPage.SECTIONS.map(([heading, intro, items]) => {
      const id = HelpPage.id(heading);
      return el("section", { class: "help-section", id: "help-" + id, "data-section": id },
        el("h3", { class: "section-title", tabindex: "-1" }, HelpPage.heading(heading)),
        intro ? el("p", {}, intro) : null,
        el("dl", {}, items.flatMap(([term, text]) => [el("dt", {}, term), el("dd", {}, text)])));
    });
    const toc = this.contents();
    this.watch(toc, sections);
    // Opened at a section (#/help/teams): go there once the page is drawn (the router scrolls to the top first).
    if (this.param) requestAnimationFrame(() => HelpPage.jump(this.param));
    return [
      Page.head("Help"),
      el("div", { class: "help-layout" }, toc, el("div", { class: "help" }, sections)),
    ];
  }
}
