# TODO

Open work, most urgent section first. Last reviewed against the code and live data on 2026-12-28.
What the site already does is in the [README](../README.md).

## Fix first (small)

- **Projections page is too wide on phones.** At 375 px the page lays out 777 px wide. The hidden
  "vs average" labels (`.sr-only`, `position: absolute`) escape the table's scroll area; giving
  `.table-card` `position: relative` should contain them.
- **Waiver ideas count games for injured drops.** `GmRecommendations.waiverDelta` credits a player
  who is out with all his team's remaining games, so dropping him looks worse than it is. Count 0
  games for O / IR / SUSP.
- **Waiver ideas drop players from an IR slot.** That doesn't open an active roster spot, so the add
  may not be allowed. Only suggest it when the team has an open active spot.
- **Roster % is missing for every free agent.** `EspnClient._free_agents` passes no metadata, so the
  GM cards can't show it for adds.
- **`npm --prefix worker test` fails on Node 24.** The `--experimental-default-type` flag is gone;
  plain `node --test test/*.test.js` works. CI still passes because it uses Node 22.
- **Schema version is out of step.** `league.json` is version 5, but `web/js/state/league.js` expects
  4 (a console warning on every load) and ARCHITECTURE.md says 4. Add a test that they match.

## Before the playoffs (week 19 starts 2027-02-22)

- **Keep playoff weeks out of the regular season.** `LeagueStats` adds every finished week to the
  record and season totals, and `PlayoffChance` and the Charts standings do the same. Stop at
  `regular_season_weeks`, and show playoff results separately.
- **Real bracket.** The Projections bracket is seeded from average projected finish, with round
  lengths and six teams written into the page. Once the playoffs start, show the actual matchups,
  scores and winners.
- **Trade deadline.** Hide the GM page's trade ideas after it (`espn-api` has it as
  `settings.trade_deadline`), and show the date before then.

## Before the season ends (last week ends 2027-03-28)

- **Stop off-season updates.** The Worker starts 106 updates a day all year. Once ESPN moves to a new
  season that the league hasn't started, each one will probably fail and send an email. Pause
  outside the season.
- **Keep past seasons.** The `data` branch holds one replaced commit, so the new season overwrites
  this one. Save a final `league.json` per season, then add a season picker and all-time records.

## GM page

The page already has matchup-based add/drop ideas and season-based trade ideas for every team,
worked out in the browser for free. Still missing:

- **Start / sit:** who to start each day this week, from games, slots, injuries and the categories
  still in play. `StarterGames` already matches players to slots.
- **Strengths and weaknesses:** a short summary of the categories a team wins and loses, its recent
  trend, and how far it is from the next team. Today the page only shows the four biggest needs.
- **Fairer trades for stars.** Value is a percentile, so the best player and the 7th best look almost
  equal, and one-for-one offers for a top star pass as fair. Compare actual value instead.
- **More waiver ideas:** on 2026-12-28 four of the six teams got none. Say which rule blocked them, or
  relax the rules in steps.
- **Recent form:** use the last few weeks as well as the season average, here and in `WinChance`.
- **Optional: Claude-written tips.** Only worth it if the rules above aren't enough, because it would
  be the project's first cost. Run it once a day in `update.yml` with `ANTHROPIC_API_KEY` as a
  repository secret and a monthly spending limit. Tips can't be private while everyone shares one
  password (see Login).

## Accuracy

- **Season FG% / FT%** average the weekly percentages. Made ÷ attempted over the season is more
  accurate and changes ranks: on 2026-12-28 two teams would swap 4th and 5th in FG%. Finished weeks
  already have makes and attempts per player.
- **Win chance** estimates this week's shot attempts from points. Use the starters' real attempts,
  already in the live week's `players`.
- **Check the predictions.** Save each week's projections and win chances, then compare them with the
  results to tune `WinChance` (90% / 60% chance to play, stat spread).

## Reliability

- **Test before deploying.** `pages.yml` deploys every push to `web/` without waiting for `tests.yml`,
  so a broken page can go live.
- **Page tests.** No page or component has a test. Add a browser test that opens every page with the
  sample league, at phone and desktop width, and fails on errors or sideways scrolling.
- **Say when updates stop.** "Updated" only moves when data changes, so a quiet day and a broken
  update look the same. Record the last successful check and show a notice when it's old.
- **One alert per outage.** Expired ESPN cookies fail every 10 minutes and email each time. Also warn
  before the Worker's GitHub token expires.
- **Smaller download.** `league.json` was 658 KB (103 KB compressed) in week 11, over half of it past
  weeks, and an open page downloads it again after each change. Move finished weeks to their own file.

## Login

- **One password per team.** With a shared password, anyone in the league can log in as any team and
  change its theme. Private features (tips, notes, alerts) need this first.
- **Private data.** `league.json` is public. If that matters, serve it from the Worker to logged-in
  members only.
- **Sturdier login limit.** `RateLimiter` counts in Workers KV, which can miss attempts made at the
  same time, and every attempt uses one of the 1,000 free daily writes. Use Cloudflare's rate
  limiting binding.

## Phone layout

- **Menu:** only about three of the seven tabs fit, with little sign that the rest scroll.
- **Season page:** the standings table starts below the leaders and records, more than a full screen
  down. Put it first.

## Ideas

- **Weekly recap:** results, biggest upset, best performances and rank changes after each week.
- **Alerts:** injuries, empty starting slots and close matchups, by email or a group chat.
- **Head-to-head:** each team's record against every other team.
- **Moves log:** adds, drops and trades, and how each one turned out.

## Code cleanup

- **Split `EspnClient`** (749 lines): matchups, lineups, player cards and schedule are separate jobs.
  It also uses private `espn-api` methods, which is why that package is pinned.
- **Update docs:** LIMITS.md still gives the `league.json` size from 2026-12-24 (430 KB).
