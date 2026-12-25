# Free-tier limits

What the project runs on a schedule, the free limits of each service it uses, and how much room
is left. Reviewed on **2026-12-03**; limits change, so recheck the sources at the bottom before
relying on a number.

The project costs nothing: the GitHub repository is public (Actions minutes and Pages are free for
public repositories) and the Cloudflare account is on the Workers Free plan, which can't be billed.
Going over a Cloudflare free limit makes those requests fail until the daily reset (00:00 UTC); it
never charges.

## What runs on a schedule

| Where | Schedule | What it does |
|---|---|---|
| Cloudflare Worker cron (`worker/wrangler.toml`) | `*/10 0-7,13-23 * * *`: every 10 minutes through 19 UTC hours, 114 times a day | Only the runs from 9:00 AM to 2:30 AM New York time act (`worker/src/update-trigger.js`): each starts the GitHub update. So **106 updates a day**. |
| GitHub schedule (`.github/workflows/update.yml`) | `47 13,18,23 * * *`: 3 tries a day | Backup for the Worker. A try that finds an update in the last hour stops after a few seconds. |
| Each update | about 45 seconds | Reads ESPN, puts `league.json` on the `data` branch if it changed. |
| Website deploy (`pages.yml`) | only after an update that changed the data | Deploys `web/` from `main` plus the data branch's `league.json`. |

Until Dec 3, 2026 the updates ran twice a day (7 AM and 3 PM). Moving to every 10 minutes came with
three savings, so the extra runs cost far less than 50 times as much:

- **Fewer ESPN requests per update.** The update reads the last published `league.json` back and,
  after the day's first update, takes finished weeks, the draft order and the season from it. Only
  the week in progress is read from ESPN: about 6 requests instead of 20 (week 7) to 45 (late
  season). The Teams page's "Starter games" adds one request per future day on each update so saved
  daily lineup changes appear promptly, plus one request per newly finished day; finished days are
  reused, and their games are counted again from the player cards the update reads anyway.
  The day's first update still reads everything, so ESPN's stat corrections come through.
- **Deploy only on change.** Between games nothing changes, so most updates end without a deploy.
- **No data commits on `main`.** `league.json` lives on the `data` branch in a single commit that
  each change replaces, so the repository doesn't grow (51 data commits had piled up on `main` by then).

## Limits and use

| Service | Free limit | Use with updates every 10 minutes |
|---|---|---|
| Cloudflare cron triggers | 5 cron schedules per account (a limit on schedules, not on how often each fires) | 1 |
| Worker requests | 100,000 a day | About 114 cron runs plus page loads and logins: a few hundred |
| Worker CPU time | 10 ms per request | Fine: each request only checks a login, a theme or the time |
| Worker subrequests | 50 per request | 1 (league.json for logins, or GitHub for the cron) |
| Workers KV | 100,000 reads, 1,000 writes, 1,000 deletes a day; 1 GB | About 2 writes per login (rate limit count, then reset) and 1 per theme change |
| Workers Logs | 200,000 events a day, kept 3 days | A few hundred. From Dec 1, 2026 these follow Cloudflare Observability pricing; a free account still can't be charged |
| GitHub Actions | Free for public repositories, no stated cap on minutes; 20 jobs at once; 1,000 API requests an hour per repository | About 106 update jobs a day (under 2 hours of runner time) plus a deploy job for each update that changed the data; the backup tries make 1 API request each |
| GitHub API for the Worker | 5,000 requests an hour for the fine-grained token | 6 an hour (one "Run workflow" per update) |
| GitHub Pages | 1 GB site; 100 GB a month of downloads (soft); 10 builds an hour (doesn't apply to sites deployed by an Actions workflow, like this one); 10-minute deploy timeout | Site about 1 MB; `league.json` about 430 KB on Dec 24, 2026 (73 KB compressed in transfer), growing each week |
| Repository size | About 1 GB recommended | 4.8 MB; the data branch stays one commit, so updates add nothing |
| ESPN fantasy API | Unofficial, no published limit | An estimated 1,000 requests a day (the day's first update 20–50, then about 6 each, plus 1 for each day left in the week and 1 when a day finishes) |

The Cloudflare figures are estimates from the code: Claude's Cloudflare access couldn't read the
Worker's usage. The real numbers are in the Cloudflare dashboard under Workers & Pages →
`nbafantasy-api` → Metrics.

## How often updates could run

- **Cloudflare isn't the limit.** An update started every minute would use under 2% of the daily
  requests, and 4 of the 5 cron schedules are spare.
- **GitHub isn't the limit either.** An update takes under a minute, so every 5 minutes would still
  fit, but runs could start to queue behind each other on slow ESPN days.
- **ESPN is the real limit.** Its fantasy API is unofficial and has no published limit. If ESPN
  starts refusing requests, every update fails (a failed run emails you). Every 10 minutes keeps the
  daily requests at about 1,000, against 2,400–5,100 if each update read the whole season. Going to
  every 5 minutes would double that.

## Things to watch

- **The GitHub token the Worker uses expires** (`GITHUB_TOKEN` secret in Cloudflare, docs/SETUP.md
  step 5). When it does, on-time updates stop and only GitHub's unreliable schedule is left. Check
  its date in GitHub under Settings → Developer settings → Fine-grained tokens.
- **GitHub turns off scheduled workflows in a public repository after 60 days without activity.** Only
  the backup tries depend on it; updates started by the Worker aren't affected.
- **Failed runs email you.** With 106 updates a day, an ESPN outage or expired cookies can send many
  emails in a row; fix the cause (docs/SETUP.md) or disable the workflow for a while.

## Sources

- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Workers pricing (KV, Workers Logs)](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- [Cloudflare Observability pricing](https://developers.cloudflare.com/observability/pricing/)
- [GitHub Actions billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage)
- [GitHub Actions usage limits](https://docs.github.com/en/actions/reference/usage-limits-billing-and-administration)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
