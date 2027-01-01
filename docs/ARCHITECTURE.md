# Architecture

How the project fits together. Back to the [README](../README.md) · See also [Setup](SETUP.md)

## Overview

**The scheduled update** (every 10 minutes from 9 AM to 2:30 AM New York time on GitHub Actions, or
`python3 fantasy_update.py` by hand):

```mermaid
flowchart LR
    A["update.yml<br/>every 10 min, 9 AM–2:30 AM ET"] --> B["EspnClient<br/>fetch league"]
    B --> C{"LeagueValidator<br/>complete?"}
    C -- no --> X["Stop<br/>nothing changes"]
    C -- yes --> E["LeagueJson<br/>league.json"]
    E --> G["DataBranch<br/>data branch"]
    G -- changed --> H["pages.yml<br/>GitHub Pages"]
```

**The website** (static files on GitHub Pages; login and themes on a Cloudflare Worker):

```mermaid
flowchart LR
    U["Browser<br/>web/js"] -- "page + league.json" --> P["GitHub Pages"]
    U -- "login, themes" --> W["Cloudflare Worker<br/>worker/"]
    W -- "team names" --> P
    W --> K[("Workers KV<br/>theme picks, team passwords, session versions")]
```

## How a run works

1. **Start.** The Worker's `UpdateTrigger` starts the **Update league data** workflow
   (`.github/workflows/update.yml`) every 10 minutes from 9:00 AM to 2:30 AM New York time (SETUP
   step 5), and the workflow runs `fantasy_update.py` on GitHub's servers in two jobs: **build**
   (`--no-site`) has the ESPN cookies and only read access and uploads `data/site/league.json` as
   an artifact; **publish** (`--publish-file`) downloads it, checks it is a league of the current
   schema, and puts it on the data branch. Publish has write access but no cookies and runs only
   the standard library, so no package ever sees the cookies and push access together. GitHub's own schedule is
   only a backup (three tries a day, skipped when an update succeeded in the last hour), because it
   often starts runs late or skips them. `Config` reads the secrets as environment variables because
   there is no `config.json`. You can also run it by hand on a computer; then, if `.venv/` exists,
   the script restarts itself with that Python.
2. **Prepare.** `Paths.prepare()` creates `data/`.
3. **Lock.** `RunLock` creates `data/.update.lock` holding the process ID, so two runs on one
   computer can't overlap (on GitHub, the workflow's `concurrency` group does the same).
4. **Fetch.** `EspnClient` loads the league once, which includes every team's roster and the NBA
   schedule. It then reads the scoreboard and box scores for each matchup period up to the current
   one, and the players' cards (one extra request) for the weekly player stats. To save ESPN
   requests, it first reads the last published `league.json` back from the data branch
   (`PublishedLeague`): if that file was already fully refreshed today (New York date, its
   `refreshed_on`), finished weeks, the draft order and the season are taken from it and only the
   week in progress is read from ESPN. The day's first update reads everything, so ESPN's stat
   corrections still come through; so does any update after a team is renamed. `NbaSeason` turns
   ESPN's schedule into the season's games and the fantasy weeks' dates. The weekly player stats and
   the schedules are extras: if ESPN doesn't send one, the run logs a warning and carries on without it.
   The current free-agent pool is one more optional request; a failure leaves only the GM page's
   waiver section empty and does not block the rest of the update.
5. **Validate.** `LeagueValidator` refuses data that looks incomplete. If it fails, nothing is
   written or published.
6. **Build the website.** `LeagueJson` uses `LeagueStats` to compute the ranks and totals;
   `SiteBuilder` copies `web/` and writes `league.json` into `data/site/`.
7. **Publish the website** (when `publish_site` is `true`, or with `--publish`; never with
   `--no-site`; on GitHub, the publish job's `--publish-file` does only this step). `DataBranch` puts the new `league.json` on the `data`
   branch, which holds only that file in a single commit: each change replaces the commit
   (force-push, guarded so it only replaces the commit it read), so the data never piles up in the
   repository and `main` holds only code. It works on git objects directly, never touching a working
   branch. Nothing is pushed when only the timestamp changed. Only when the data changed,
   `update.yml` runs the **Deploy website** workflow (`.github/workflows/pages.yml`), which deploys
   `web/` from `main` plus `league.json` from the data branch to GitHub Pages.
   GitHub Pages lets browsers keep files for 10 minutes, so each deploy renames `js/` to
   `js-<commit>/` and `style.css` to `style-<commit>.css` and points `index.html` at them; a visitor
   never gets a new page with old scripts.
8. **Report.** Success or failure goes to the log (stdout). On GitHub, warnings and errors also show
   on the run's summary page, and a failed run (exit 1) emails you.

## Code layout

One class per file, and each file is named after its class (`LeagueStats` → `league_stats.py`,
`SortableTable` → `sortable-table.js`).

```
fantasy_update.py                 entry point: .venv switch, then Application(root).main()
nbafantasy/
├── app/
│   ├── application.py            Application (singleton): paths, run lock, logging failures
│   ├── sync_pipeline.py          SyncPipeline: the steps of a run (fetch, build, publish)
│   └── run_options.py            RunOptions: the command-line flags
├── common/
│   ├── singleton.py              Singleton: metaclass, one instance per process
│   ├── sync_error.py             SyncError: a known problem that stops the run
│   ├── logger.py                 Logger (singleton): the run's log; GitHub annotations on Actions
│   ├── files.py                  Files: atomic write, read
│   ├── retry_policy.py           RetryPolicy: retries temporary errors
│   └── run_lock.py               RunLock: stops two runs overlapping
├── config/
│   ├── paths.py                  Paths: where every file lives
│   └── config.py                 Config: config.json, or environment variables (GitHub secrets)
├── models/
│   ├── categories.py             Categories: the 9 scoring categories and player stats
│   ├── league_data.py            LeagueData
│   ├── week.py                   Week
│   ├── matchup_row.py            MatchupRow
│   ├── team_roster.py            TeamRoster
│   ├── player.py                 Player
│   ├── player_week.py            PlayerWeek
│   └── team_player_week.py       TeamPlayerWeek
├── espn/
│   ├── espn_client.py            EspnClient: ESPN -> LeagueData
│   ├── nba_season.py             NbaSeason: the NBA season's games and the fantasy weeks' dates
│   ├── starter_days.py           StarterDays: each finished day's starters this week and their games
│   ├── live_totals.py            LiveTotals: the week in progress added up from the starters' games
│   └── league_validator.py       LeagueValidator: data checks before anything is replaced
├── stats/
│   ├── ranking.py                Ranking: tie-aware ranks ("1, 2, 2, 4")
│   ├── league_stats.py           LeagueStats: weekly ranks and season totals
│   ├── weekly_row.py             WeeklyRow
│   ├── win_chance.py             WinChance: each matchup's chance to win the week in progress (a simulation)
│   ├── playoff_chance.py         PlayoffChance: rest-of-season simulation (playoffs, top-two bye, last, average finish)
│   └── season_row.py             SeasonRow
└── website/
    ├── league_json.py            LeagueJson: what goes into league.json
    ├── site_builder.py           SiteBuilder: web/ + league.json -> data/site/
    ├── data_branch.py            DataBranch: league.json -> the data branch (one commit, replaced)
    ├── published_league.py       PublishedLeague: the last league.json, read back to save ESPN requests
    └── site_publish_result.py    SitePublishResult
web/
├── index.html, style.css         the page and its styles
├── themes.json                   the team color themes
└── js/                           ES modules, one class each (see "Website" below); main.js starts the app
worker/                           Cloudflare Worker: login, team themes, on-time update starts (src/, test/, wrangler.toml)
tests/                            one test file per class (test_league_stats.py, ...); sample_league.py
                                  holds SampleLeague, a made-up league for tests
scripts/                          setup.sh (venv + a first run), preview.sh (site + Worker on localhost,
                                  see PREVIEW.md), remove-mac-schedule.sh (old launchd job)
.github/workflows/update.yml      the update (started by the Worker every 10 min, 9 AM–2:30 AM New York
                                  time); deploys the site when the data changed
.github/workflows/pages.yml       deploys web/ + the data branch's league.json to GitHub Pages (versioned
                                  script paths)
.github/workflows/worker.yml      tests and deploys worker/ to Cloudflare when it changes on main
.github/workflows/tests.yml       runs all the tests on pull requests and pushes to main
requirements.in                   the Python packages the update needs (espn-api is pinned)
requirements.txt                  generated from requirements.in: every package pinned with hashes
                                  (setup.sh and the workflows install it with --require-hashes)
.github/dependabot.yml            weekly update PRs for actions (pinned by commit), pip and worker/ npm
.githooks/pre-commit              blocks commits of private files and secrets
```

Each step is a class that receives what it needs (`Config`, `Paths`, `RetryPolicy`) in its
constructor, and steps exchange only the plain data objects in `models/`. There are no
module-level functions: helpers are static methods on a class (`Files`, `Ranking`).

**Singletons.** Classes that must exist once per process use the `Singleton` metaclass:
`Logger` (the one log stream) and `Application`. Calling the class returns the same
instance every time; `reset()` exists for tests. Data and settings (`Paths`, `Config`) are
deliberately *not* singletons, so tests can build them with different values.

**Website (`web/js/`)** follows the same layout with ES modules, one class per file:

| File | Class | Role |
|---|---|---|
| `util/dom.js`, `util/format.js`, `util/rank-color.js`, `util/team-color.js` | `Dom`, `Format`, `RankColor`, `TeamColor` | Stateless helpers (static methods): building elements, number formats, rank colors, light and dark team colors |
| `shared/theme-assignment.js` | `ThemeAssignment` | Which theme each team has; also used by the Worker, so both agree |
| `state/preferences.js` | `Preferences` (singleton) | The viewer's switch choices, kept in `localStorage` |
| `state/league.js` | `League` (singleton) | Loads `league.json` and answers lookups (standings, a team's history) |
| `state/api-client.js` | `ApiClient` (singleton) | Calls the Worker; its address is the `nbafantasy-api` meta tag in `index.html` |
| `state/session.js` | `Session` (singleton) | Who is logged in: the Worker's signed token (never the password), in `localStorage` with "Remember me", else `sessionStorage`; keeps the renewed token `/me` sends |
| `state/nba-schedule.js` | `NbaSchedule` | The season's NBA games by day and by fantasy week (Schedule page) |
| `state/starter-games.js` | `StarterGames` | The Teams page's "Starter games" tile: active-slot starter games whose NBA game has begun this week (OUT/DNP included) / games scheduled in the starting lineups saved on ESPN for every day of the matchup; a missing saved day falls back to a games-left estimate from the current roster |
| `state/team-leaders.js` | `TeamLeaders` | Season and selected-week player leaders from credited stats for one team or the whole league; used by the Teams, Weekly and Season pages for PTS, REB, AST, STL, BLK, 3PM and highest TO |
| `state/best-performances.js` | `BestPerformances` | Season and selected-week single-game highs in seven counting categories, including highest TO and preserving the fantasy team credited with each performance |
| `state/win-chance.js` | `WinChance` | The Weekly and Projections pages' win chances, category chances and projected final stats (`win_chance`) for the week in progress |
| `state/week-projection.js` | `WeekProjection` | Selected-week live forecasts or final results, with team averages from completed weeks before that week |
| `state/gm-recommendations.js` | `GmRecommendations` | The GM page's matchup-weighted waiver scoring and season-rank trade fits |
| `state/team-themes.js` | `TeamThemes` (singleton) | Each team's color theme, from the Worker or, without one, the defaults |
| `components/widgets.js` | `Widgets` | Shared pieces: team name with color dot, result badges, the switches, the week picker |
| `components/dropdown.js` | `Dropdown` | A drop-down list for the mouse and keyboard (the week and stat pickers); a week in progress shows a red "· Live" |
| `components/sortable-table.js` | `SortableTable` | A table whose columns sort on click; remembers each table's sort |
| `components/stat-leaders.js` | `StatLeaders` | The shared seven-card player-leader grid used by the Teams, Weekly and Season pages |
| `components/best-performances.js` | `BestPerformanceCards` | Single-game best-performance cards; league-wide cards match Stat leaders and collapse multi-player ties behind their tie count, while the dense Teams-page section has a distinct record-panel treatment |
| `components/account-menu.js` | `AccountMenu` | The header's menu for the logged-in team: "My team", "Team theme…" and "Log out / switch team" |
| `components/login-gate.js` | `LoginGate` | The login screen shown until someone logs in (username = team name, any case; the team's own password or the league password) |
| `components/theme-dialog.js` | `ThemeDialog` | Pick a free theme |
| `pages/page.js` → `season-page.js`, `weekly-page.js`, `projections-page.js`, `gm-page.js`, `team-page.js`, `schedule-page.js`, `charts-page.js`, `help-page.js` | `Page` → `SeasonPage`, `WeeklyPage`, `ProjectionsPage`, `GmPage`, `TeamPage`, `SchedulePage`, `ChartsPage`, `HelpPage` | One class per page; the base class builds the category columns. `HelpPage` (linked from the footer) explains every page, with a contents sidebar that jumps between sections (`#/help/<section>` opens at one); update its text when a page changes |
| `components/line-chart.js` | `LineChart` | A one-line-per-team SVG chart (legend, crosshair with a readout under the chart, table view); on a narrow chart the week labels shorten to numbers, and skip weeks if they still don't fit |
| `router.js` | `Router` | Maps `#/season`, `#/weekly/<n>`, `#/projections/<n>`, `#/gm/<team>`, `#/team/<name>`, `#/schedule/<n>`, `#/charts`, `#/help` to a page |
| `app.js` | `App` (singleton) | Loads the data, then shows the login screen or the current page; an open page loads `league.json` and the team themes again every 10 minutes (and when it comes back into view) and redraws if an update changed them or a new New York day started |
| `main.js` | (none) | Entry point: `App.instance().start()` |
| `loading-skeleton.js` | `LoadingSkeleton` | A plain script (not a module) that `index.html` runs before the first paint: while the data loads, it draws gray blocks in the shape of the page being opened (or the login card), using the pages' own layout classes. Update it when a page's layout changes |

The JavaScript singletons are created with `X.instance()`; calling `new X()` a second time throws.

**Team colors.** `web/themes.json` lists the themes (id, name, color). Every team has one, and no
two teams share one: a team keeps the theme it picked, the others get a default by league order.
From that one color, `util/team-color.js` works out a light and a dark mode version for name buttons
(`--team-fill`), chart lines (`--team-line`) and text (`--team-text`); pages set them on anything that
belongs to a team, and the CSS picks the version for the mode in use. The logged-in team's rows are
tinted with its color. `worker/test/team-color.test.js` checks the contrast of every theme in both
modes, so run it after adding a theme.

**Light and dark mode** follow the device's setting (`prefers-color-scheme` in `style.css`); there is
no switch on the site.

**Login and themes (`worker/`).** A Cloudflare Worker, one class per file in `worker/src/`:

| File | Class | Role |
|---|---|---|
| `index.js` | (none) | Worker entry point: every request goes to `ApiWorker`, the crons to `UpdateTrigger` |
| `update-trigger.js` | `UpdateTrigger` | Every 10 minutes from 9 AM to 2:30 AM New York time, starts the "Update league data" workflow on GitHub (`GITHUB_TOKEN` secret) |
| `api-worker.js` | `ApiWorker` | Routes `GET /themes`, `POST /login`, `GET /me` (also hands out a renewed token), `PUT /me/theme`; CORS for the site |
| `login-service.js` | `LoginService` | Checks team + password: the team's own (`TeamCredentials`) or, without one, the league password (compared via SHA-256 digests); issues a session |
| `password-hash.js` | `PasswordHash` | Salted PBKDF2-SHA256 hashes (`pbkdf2$<iterations>$<salt>$<hash>`), made by `worker/scripts/team-password.mjs` |
| `team-credentials.js` | `TeamCredentials` | Each team's password hash in Workers KV (`team-password:<team>`), and the tag tokens carry so a new password logs that team out |
| `sessions.js` | `Sessions` | Issues, verifies and renews tokens: 12 hours, or 30 days sliding with "Remember me", never past `SESSION_END`; checks the team's session version and password tag |
| `session-versions.js` | `SessionVersions` | Each team's session version in Workers KV (`session-version:<team>`); raising it logs that team out |
| `session-token.js` | `SessionToken` | Signs and verifies tokens (HMAC-SHA256). The key includes the league password, so changing it logs everyone out |
| `login-guard.js` | `LoginGuard` | Rate limits with Workers Rate Limiting bindings (no KV write per attempt): 5 tries a minute per IP (IPv6 per /64); too many wrong passwords league-wide lock the league password for 15 minutes (one KV key) |
| `theme-registry.js` | `ThemeRegistry` | Theme picks in Workers KV; refuses a theme another team has (409) |
| `league-teams.js` | `LeagueTeams` | The valid team names, read from the published `league.json` |
| `http.js`, `http-error.js` | `Http`, `HttpError` | JSON responses (all with `nosniff`), CORS headers, request bodies (JSON only, 415 otherwise; at most 4 KB, 413), errors |

The league password and token key are Worker secrets, never in the repo; team passwords exist only
as salted hashes in KV. `worker/test/` runs with `node --test` against an in-memory KV and fake
rate-limit bindings.

## Data model

| Class | Holds |
|---|---|
| `LeagueData` | `teams` (ESPN order), `weeks`, `rosters` (team name → `TeamRoster`; players include ESPN roster percentage and acquisition context when available), `free_agents`, `season_year`, `draft_order`, `refreshed_on` (the New York date of the last update that read everything from ESPN), playoff settings and future fantasy matchups, and the NBA schedule: `nba_schedule` (each NBA team's games for the next 8 days), `nba_games` (the whole season) and `fantasy_weeks` (each week's dates) |
| `Week` | `number`, `final` (finished or in progress), `rows`, `players` (team name → its `TeamPlayerWeek`s) |
| `MatchupRow` | One team's side of a matchup: opponent, category W/L/T, result (`W`/`L`/`T`/`Live`), the 9 category stats |
| `TeamRoster` | A team's `players`, sortable into lineup order |
| `Player` | Lineup slot, name, NBA team, positions, injury status, season per-game averages, `weeks` (week → `PlayerWeek`) |
| `PlayerWeek` | One player's games in one fantasy week: how many, their summed stats and the individual NBA-game performances |
| `TeamPlayerWeek` | What one player added to one fantasy team in one week: id, name, games, summed stats and the individual NBA-game performances credited to that team |

The league uses 9-category head-to-head scoring: FG%, FT%, 3PM, REB, AST, STL, BLK, TO, PTS.
For TO, fewer is better.

## Website

`league.json` (schema version 4) holds:

- `title`, `season_year`, `generated_at`, `categories`, `lower_is_better` (TO), `player_stats`
- `teams`: names in ESPN order (no "my team": the site uses whoever is logged in)
- `draft_order`: the first-round pick order, empty before the draft. The Season table's "Draft order" sort and the Charts legend use it.
- `starter_games`: `{"week", "days": {"2026-11-30": {team: games}}, "lineups": {"2026-11-30": {team: [ESPN player id]}}, "today": {"day", "played": {team: [{"slot", "name"}]}}, "scheduled": {"2026-12-04": {team: games}}}`, the games each team's starters
  played on each finished day of the week in progress. A game counts when the player was in a
  starting slot that day (not Bench or IR) and played, so a player dropped since still counts for
  the days he started and a benched game doesn't. `StarterDays` reads each finished day's lineup
  (one ESPN request per day; finished days are reused until the next full refresh) and checks the
  game on the player cards, which include the dropped players. `lineups` (who started each day)
  is kept so later updates needn't ask ESPN for those days again. `today` lists, for the day in
  progress, the starters who have already played (their player card has the game), with their slot
  and name, and `starters`: every active starter today with his NBA team, so the Teams page counts
  tonight's games as soon as they begin.
  `scheduled` is calculated from the starting lineups currently saved on ESPN for every day in the
  matchup, so manual daily lineup changes are reflected in the tile's full-week total.
- The week in progress's scores: ESPN's live matchup score (`cumulativeScoreLive`, asked for with
  the `mLiveScoring` view) where ESPN sends one, else its matchup score (`cumulativeScore`), which
  can lag hours behind the games. `LiveTotals` checks it against the starters' own games (each
  day's lineup plus the player cards, today's lineup included) and uses those totals for any
  matchup where ESPN's count is behind. Each update logs which score it used ("Week 9 score: ...").
- `refreshed_on`: the New York date of the last update that read everything from ESPN (the next
  update on the same date reuses finished weeks from this file).
- `standings`: team names in ESPN's current standings order, including the league's configured
  tiebreakers such as head-to-head record.
- `season`: record, category record, stats, league ranks, average rank, weeks played, and
  `per_week` averages with their own ranks; `season_completed` is the same from finished weeks only
- `weeks`: each team's matchup row with stats, weekly ranks, average and overall rank, and `players`: each team's players whose
  stats counted that week. Each player includes the weekly total plus `performances`, the individual
  NBA-game lines for PTS, REB, AST, STL, BLK, 3PM and TO that were credited to that fantasy team. This powers
  both the cumulative leaders and the single-game records, including the correct team when a player moved midweek.
- `rosters`: players in lineup order with ESPN athlete IDs (used for headshots), per-game averages
  (FG%/FT% as made ÷ attempted), and
  `weeks`: `{"<week>": {"games", "totals"}}` with each week's summed stats (weeks without a game left out).
  They come from ESPN's player cards (one extra request), summed by the days in each week; if that
  request fails the update still runs and the Teams page shows season stats only.
- `free_agents`: ESPN's top 100 available players with the same ID, per-game stat, position, NBA-team
  and injury fields as roster players (but no team roster or weekly history). The GM page uses this
  optional pool for waiver suggestions; a failed ESPN request publishes an empty list.
- `nba_schedule`: each NBA team (by ESPN abbreviation, e.g. `ORL`) → its games in the next 8 days
  (`start` in UTC, `opp`, `home`, `tbd`). The Teams page shows today's game (New York date) after
  each player's name: opponent (`@` for away) over the tip-off time, or `-`.
- `nba_games`: every NBA game this season (`start` in UTC, `away`, `home`, `tbd` when only the day
  is set), and `fantasy_weeks`: each fantasy week's first and last day, Monday to Sunday (from the
  league's matchup periods, so a longer week such as the All-Star break is one week). The Schedule
  page shows them; if ESPN doesn't send the schedule, the update still runs and the page is empty.
- `win_chance`: `{"week", "simulations", "teams": {team: {"win": 0.62, "categories": {"FG%": 0.71, ...}, "projected": {"FG%": 0.481, ...}}}}`,
  each team's chance to win its matchup in the week in progress and each category (a tie counts
  half), or `{}` with no week in progress or no NBA schedule. `WinChance` starts from the category
  totals so far and plays the rest of the week out 10,000 times: each NBA game that isn't over
  (one under way counts for the share left, estimated from its start time) adds the season per-game averages of the players with a game that day, most minutes first, up to
  the number of starting slots (players on IR, out or suspended sit; each game is played 90% of the
  time, 60% for day-to-day players), with game-to-game spread. FG%/FT% attempts so far are
  estimated from the points so far. A fixed random seed keeps the numbers the same when nothing
  changed, so such an update still publishes nothing.
- `playoff_chance`: each team's chance to finish in one of ESPN's configured playoff places (`make`),
  earn a top-two first-round bye (`bye`), finish last (`last`) and its average finishing place
  (`place`), from 10,000 rest-of-season simulations. When every team makes the playoffs the site
  leaves out `make`. The live matchup uses `win_chance`; later regular-season
  matchups use a smoothed blend of completed matchup and category records. Equal records use
  head-to-head results first, then category strength and current ESPN standings order.

It is built from an allow-list of fields, so nothing from `config.json` can reach it.

`web/js/` renders eight hash-routed pages (`#/season`, `#/weekly/<n>`, `#/projections/<n>`, `#/gm/<team>`, `#/team/<name>`, `#/schedule/<n>`, `#/charts`, `#/help`) with no
libraries or build step. Every table sorts by any column, category cells are tinted by rank
(green = 1st, red = last), and a Stats/Ranks switch shows values or ranks. The Season page also
switches between totals and per-week averages (fair to teams that had a bye) and, while a week is
in progress, between including and excluding it. Switches are remembered in `localStorage`.

- **Season:** standings and season totals or per-week averages, plus the whole league's cumulative
  player leaders and single-game season records in seven counting categories (highest TO, like the other records).
  Leaders and records always include the live week so far; table switches affect only the table.
- **Weekly:** one week's matchups, whole-league cumulative leaders, single-game week records and category breakdown, picked from a drop-down (the week in
  progress is marked "· Live"). In the week in progress, each matchup card shows both teams' win
  chance with a bar in their colors, and the category breakdown has a "Win %" column (each team's
  chance to win its matchup).
- **Projections:** pick a week with the dropdown or arrows. The live week shows projected final totals
  and matchup/category win chances; finished weeks show actual final stats and 100%/0% for the
  recorded winner/loser (50% each for actual ties). Comparisons use each team's completed-week
  averages before the selected week. Historical starter-game counts are omitted because daily
  lineup schedules are retained only for the current week. The regular-season chances of a top-two
  first-round bye or last place, average finish and six-team projected playoff bracket always use
  the latest data. The bracket has a one-week first round and two-week semifinals and final,
  seeded from average finish.
- **GM:** pick any team for waiver add/drop ideas that emphasize close projected categories against
  this week's opponent and games that have not tipped off, plus one-for-one and 1-for-2 trade fits
  based on completed-season category ranks. Waiver drops are limited to expendable bottom-roster players
  using contextual rank, ESPN roster percentage, playing time and production, team tenure and acquisition
  context. Contextual player ranks blend all-category value with
  role and broad production. Uneven deals require the lone player to be meaningfully higher ranked
  than both useful players in the package, while still discounting the second player for the extra
  roster spot. The page targets three ideas of each format and gives extra weight to exchanges that
  help both teams' category needs. Cards show ESPN headshots and put the recommendation reasoning
  and ranks in a Details dialog.
- **Teams:** one team's record, standing, injuries and "Starter games" this week (active-slot games begun / whole-week
  saved active-slot schedule, from `StarterGames`; OUT/DNP included), rank per category, players per position against the league average,
  season and selected-week cumulative leaders, a collapsed-by-default panel of visually separate single-game season and selected-week records,
  the roster (season or one week's stats, today's game after each name) and its matchup history.
- **Schedule:** NBA games per fantasy week, by day and per NBA team, with game counts colored.
- **Charts:** finished weeks only. Standings (place after each week) and a stat chart whose
  drop-down picks "Overall" (overall weekly rank) or one category's weekly values. Lines use team
  colors; the legend highlights a team, a crosshair (mouse, touch or arrow keys) reads a week, and
  "Show as table" lists the numbers.

`LeagueStats` computes the numbers (and also builds `season_completed`, which leaves the
week in progress out of everything): weekly rank = 1 + teams strictly better that week
(TO: fewer is better), overall = rank of the average category rank, season W/L/T counts finished
weeks only, category record and counting stats sum every week, FG%/FT% average the weekly
percentages, and league rank uses the same tie rule ("1, 2, 2, 4").

## Safety checks

| Situation | What happens |
|---|---|
| ESPN data incomplete | Validation fails and nothing changes. Checks: at least 2 teams; 2 rows per matchup in every week, the one in progress included (one bye allowed when the team count is odd; playoff weeks may have fewer matchups, but not none); category scores add up to 9; every team has a roster. |
| Temporary errors | Up to 3 tries with growing waits for network and server errors. ESPN login errors and other 4xx errors fail immediately. |
| Website publish fails | Logged, and the run exits with an error; the live site keeps the last good data. |
| Website unchanged | No push and no deploy. |
| Data branch can't be read | The update reads everything from ESPN instead (logged as a warning). |
| Crash mid-write | `league.json` is written to a temp file and then renamed, so it's never left half-written. |

## External services

| Service | Used for | Access |
|---|---|---|
| ESPN Fantasy API (`espn-api` package) | League, matchups, box scores, rosters and free agents | `espn_s2` + `SWID` cookies |
| GitHub Actions | **Update league data**: every 10 minutes from 9 AM to 2:30 AM New York time (started by the Worker); **Deploy website**: publishes `web/` and `league.json` | Repository secrets (ESPN), read as environment variables; the built-in token pushes the `data` branch and deploys Pages |
| GitHub Pages | Hosts the website | Public |

## Design decisions

- **The website is the only output.** Earlier versions also replaced a shared Google Sheet on every
  run; it was removed so there is one place to read the league, no Google login to keep alive, and
  less code. The old Sheet was left as it was.
- **The website is static and built by the same run**, so it reuses the validated data, needs no
  server, and the ESPN cookies stay in GitHub's encrypted secrets. Later ideas are in [TODO.md](TODO.md).
- **Code on `main`, data on `data`.** With updates every 10 minutes, committing `league.json` to
  `main` would add a commit (and a few KB) on almost every game-night update and make every
  `git pull` noisy. The `data` branch holds only the latest file in one replaced commit, so it never
  grows. New work happens on working branches merged into `main`.
- **Files you provide vs. files the app writes**: `config.json` sits in the project folder;
  everything generated lives in `data/`. Both are git-ignored.
