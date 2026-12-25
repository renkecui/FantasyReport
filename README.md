# Fantasy Report

Daily reports for an ESPN fantasy basketball league (9-category head-to-head), as a members-only
website.

Every 10 minutes from 9:00 AM to 2:30 AM New York time, a GitHub Actions workflow pulls matchups,
category stats, rosters and the NBA schedule from ESPN, checks them, and publishes them to a website
on GitHub Pages. It runs on GitHub's servers, so no computer needs to be on.

| Page | Shows |
|---|---|
| **Season** | Records, category wins/losses, season stats, league ranks and whole-league season stat leaders |
| **Weekly** | Every matchup by week with whole-league stat leaders, category stats and weekly ranks; in the week in progress, each team's chance to win its matchup |
| **Projections** | This week's projected final stats and win chances, and how the regular season is likely to finish |
| **GM** | Matchup-focused waiver add/drop ideas and season-focused trade fits for every team |
| **Teams** | Each roster with per-game averages (season or one week), historical team stat leaders, today's NBA game next to each player, starter games this week, positions, ranks and matchup history |
| **Schedule** | NBA games in each fantasy week, by day and by NBA team |
| **Charts** | Standings and each category week by week, one line per team |
| **Help** | What each page shows and how to use it (linked from the footer) |

**The website** has sortable, rank-colored tables that work on phones. Visitors log in first:
username = their team name, password = the league password. Each team has its own color theme,
which its member can change. Login and themes run on a small Cloudflare Worker (`worker/`). The
login keeps casual visitors out, but `league.json` itself is a public file.

**Safe by default:** ESPN data is validated before anything is published, a failed run emails you
and its log is on GitHub, and a pre-commit hook blocks secrets from being committed.

Earlier versions also replaced a shared Google Sheet on every run. It was removed; the old Sheet
is no longer updated (cleanup steps: [docs/SETUP.md](docs/SETUP.md#moving-from-the-google-sheet)).

## Quick start

```bash
git clone https://github.com/renkecui/FantasyReport.git
cd FantasyReport
# create config.json: league ID and ESPN cookies (docs/SETUP.md step 2)
scripts/setup.sh                     # optional: packages in .venv/ and a first run that publishes nothing
```

Then add the settings as GitHub repository secrets so the scheduled workflow can run.
Full walkthrough (ESPN cookies, GitHub secrets, Worker): **[docs/SETUP.md](docs/SETUP.md)**.
Trying website changes on your Mac: **[docs/PREVIEW.md](docs/PREVIEW.md)**.
Free-tier limits and how often updates can run: **[docs/LIMITS.md](docs/LIMITS.md)**.

## Usage

```bash
python3 fantasy_update.py              # update now from this computer (what the scheduled workflow runs)
python3 fantasy_update.py --no-site    # build the website in data/site/, publish nothing
python3 fantasy_update.py --publish    # publish even if config.json doesn't have "publish_site": true
./scripts/preview.sh                   # preview the website on this computer (docs/PREVIEW.md)
python3 -m unittest discover -s tests -t .   # Python tests
npm --prefix worker test               # Worker tests
```

## Layout

```
fantasy_update.py   entry point
nbafantasy/         Python package, one class per file (app, espn, stats, website, ...)
web/                the website: plain HTML/CSS and JS modules, one class per file, no build step
worker/             Cloudflare Worker: login, session tokens, team themes (Workers KV), on-time update starts
tests/              Python unit tests and a made-up sample league
scripts/            setup.sh (local setup + a first run), preview.sh (local website preview),
                    remove-mac-schedule.sh (old Mac schedule)
.github/workflows/  update.yml (the update, every 10 min), pages.yml (deploys the website), worker.yml (deploys the Worker),
                    tests.yml (tests pull requests and main)
docs/               SETUP, PREVIEW, ARCHITECTURE, LIMITS, TODO
```

`config.json` and `data/` are private and git-ignored.

Built with Python 3 (`espn-api`), GitHub Actions
(schedule) + Pages, and Cloudflare Workers. Design details: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.
