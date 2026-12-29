# TODO

Open work, in the order it should be done. Priorities agreed on 2026-12-28, after a review against the
code and live data. What the site already does is in the [README](../README.md).

**Goal:** a correct, reliable site for the whole league comes first; better GM advice comes after.
The project stays free ($0) this season. Until the playoffs, only the first two sections are
commitments.

## 1. Do first

### Small fixes

- **Projections page is too wide on phones.** At 375 px the page lays out 777 px wide. The hidden
  "vs average" labels (`.sr-only`, `position: absolute`) escape the table's scroll area; giving
  `.table-card` `position: relative` should contain them.
- **Update docs.** LIMITS.md still gives the `league.json` size from 2026-12-24 (430 KB) and 2 KV
  writes per login (the login limit no longer uses KV writes). SETUP.md step 9 still recommends a
  password per team; the league shares one instead (see Decisions).

### Waiver ideas (ship together)

On 2026-12-28 four of the six teams got no ideas. The first two fixes alone would make that worse: one
team's only possible drop was in an IR slot.

- **Count no games for injured drops.** `GmRecommendations.waiverDelta` credits a player who is out
  with all his team's remaining games, so dropping him looks worse than it is. Count 0 games for
  O / IR / SUSP.
- **Don't drop players from an IR slot.** That doesn't open an active roster spot, so the add may not
  be allowed. Only suggest it when the team has an open active spot.
- **Get roster % for free agents.** `EspnClient._free_agents` passes no metadata, so it is missing for
  every add. The next item needs it.
- **Compare the drop with the add.** Players rostered in 60% or more of ESPN leagues are never
  suggested as drops, which in a six-team league protects almost everyone. Allow a drop when the free
  agent is clearly better or similarly rostered. Keep each team's best players protected, and label the
  riskier ideas.

### Reliability

Do these before the playoff changes, which touch several pages.

- **Test before deploying.** `pages.yml` deploys every push to `web/` without waiting for `tests.yml`,
  so a broken page can go live. Block the deploy when tests fail.
- **Page tests.** No page or component has a test. Add a browser test that opens every page with the
  sample league, at phone and desktop width, and fails on errors or sideways scrolling.

### Save predictions

- **One snapshot a day** of the week's projections and win chances, in a separate public file on the
  `data` branch. Each update overwrites the last predictions, so any day not saved is lost.
  `DataBranch` holds only `league.json` today and replaces its commit, so it must learn to keep a second
  file. Include a league ID in the file.

## 2. Before the playoffs (week 19 starts 2027-02-22)

1. **Trade deadline.** Publish it (`espn-api` has it as `settings.trade_deadline`), show the date on
   the GM page, and hide trade ideas once it has passed. First, because it may come before the playoffs.
2. **Season means regular season.** `LeagueStats` adds every finished week to the record and season
   totals, and `PlayoffChance` uses those. Stop at `regular_season_weeks` for the standings, records,
   totals, player leaders and single-game records. Playoff performances still show on the Weekly page.
3. **Real bracket.** The Projections bracket is seeded from average projected finish. Once the playoffs
   start, show the actual title-path matchups, scores and winners. Consolation games stay on the Weekly
   page. `espn-api`'s `Matchup` doesn't keep which kind of game it is, so this needs ESPN's raw answer.
4. **Playoff weeks on Charts.** Include them in the category chart and mark them. Weeks 20 and 21 last
   two weeks each, so show counting stats per week, and leave a gap for a team with no matchup. The
   standings line stops at week 18.
5. **Season FG% / FT%.** These average the weekly percentages. Use made ÷ attempted over the season,
   which changes ranks: on 2026-12-28 two teams would swap 4th and 5th in FG%. Finished weeks already
   have makes and attempts per player. Explain it on the Help page.

## 3. Before the season ends (last week ends 2027-03-28)

- **Pause off-season updates.** The Worker starts 106 updates a day all year. Once ESPN moves to a new
  season that the league hasn't started, each one will probably fail and send an email. Stop
  automatically a few days after the last fantasy week, so late stat corrections still arrive, and
  resume when the new season is set up.
- **Save this season.** The `data` branch holds one replaced commit, so the new season overwrites this
  one. Keep a final `league.json`, with a league ID.

## 4. Optional this season, in this order

1. **Fairer trades for stars.** Value is a percentile, so the best player and the 7th best look almost
   equal, and one-for-one offers for a top star pass as fair. Compare actual value instead.
2. **Start / sit.** Who to start each day this week, from games, slots, injuries and the categories
   still in play. `StarterGames` already matches players to slots.
3. **Phone layout.** Only about three of the seven menu tabs fit, with little sign that the rest scroll.
   On the Season page, the standings table starts more than a full screen down; put it first.

## 5. Off-season: accounts and several leagues

One site hosts every league. People sign in with an account and switch between their leagues. Launch
accounts and several leagues together, after 2027-03-28 and ready for next season.

- **Several leagues.** Today there is one ESPN league ID, one league password and one `league.json`, and
  saved themes aren't separated by league. Data, login, themes and the update schedule all change.
- **Sign-in** with an existing account, such as Google, so the site stores no passwords.
- **Joining a league.** Each league's password becomes its join code. The member then claims a team, one
  account per team, and the site's owner can correct a wrong claim.
- **Members-only data.** Serve each league's data only to its signed-in members.
- **Adding leagues.** At first only the site's owner can, for leagues their own ESPN login can read.
- **Later version: anyone who signs up can connect their own league.**

### Next season

- **Season picker** and all-time records, from the saved seasons.

### Open questions

- How can other users connect private ESPN leagues safely? Today that needs their ESPN login cookies.
- How many leagues can the site support? Each adds about 1,000 ESPN requests a day at today's rate, and
  ESPN publishes no limit. Does $0 still apply after this season?
- How do co-managed teams work with one account per team?

## Unscheduled

- **Strengths and weaknesses:** a short summary of the categories a team wins and loses, its recent
  trend, and how far it is from the next team. Today the GM page only shows the four biggest needs.
- **Recent form:** use the last few weeks as well as the season average, on the GM page and in
  `WinChance`.
- **Win chance attempts.** This week's shot attempts are estimated from points. Use the starters' real
  attempts, already in the live week's `players`.
- **Tune `WinChance`** (90% / 60% chance to play, stat spread) by comparing the saved predictions with
  the results.
- **Say when updates stop.** "Updated" only moves when data changes, so a quiet day and a broken
  update look the same. Record the last successful check and show a notice when it's old.
- **One alert per outage.** Expired ESPN cookies fail every 10 minutes and email each time. Also warn
  before the Worker's GitHub token expires. Failures are rare so far: 12 of 2,755 runs by 2026-12-28.
- **Smaller download.** `league.json` was 658 KB (103 KB compressed) in week 11, over half of it past
  weeks, and an open page downloads it again after each change. Move finished weeks to their own file.
- **Split `EspnClient`** (about 700 lines) only if the bracket work needs it. Matchups, lineups, player
  cards and schedule are separate jobs. It also uses private `espn-api` methods, which is why that
  package is pinned.

## Ideas

- **Weekly recap:** results, biggest upset, best performances and rank changes after each week.
- **Head-to-head:** each team's record against every other team.

## Decisions

- **One password per league**, shared by its teams; different leagues get different passwords. Anyone
  who knows it can log in as any team until accounts launch. The per-team password code stays, unused.
- **`league.json` stays public** until accounts launch.
- **Dropped:** alerts (they need a delivery service and members' contact details) and the moves log (it
  needs more ESPN data). Claude-written tips are out this season because they would cost money.
