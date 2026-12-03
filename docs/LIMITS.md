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
| Cloudflare Worker cron (`worker/wrangler.toml`) | `5 11,12,19,20 * * *`: 4 times a day | Only the one in the 7 AM or 3 PM New York hour acts (`worker/src/update-trigger.js`): it starts the GitHub update. So **2 updates a day**. |
| GitHub schedule (`.github/workflows/update.yml`) | 10 tries a day, 5 around each update | Backup for the Worker. Each try checks whether the update already ran and stops after a few seconds. GitHub skips many of them. |
| Each update | about 45 seconds | Reads ESPN, commits `web/league.json`, deploys the website (`pages.yml`). |

Week of Nov 26 – Dec 3, 2026: 15 updates started by the Worker (all succeeded) and 14 of GitHub's
own scheduled tries. GitHub silently skipped most of the other ~56 tries it was due to make, which
is why the Worker starts the updates.

## Limits and use

| Service | Free limit | Use (Dec 2026) |
|---|---|---|
| Cloudflare cron triggers | 5 cron schedules per account (a limit on schedules, not on how often each fires) | 1 |
| Worker requests | 100,000 a day | A few dozen: page loads, logins, 4 cron runs |
| Worker CPU time | 10 ms per request | Fine: each request only checks a login, a theme or the time |
| Worker subrequests | 50 per request | 1 (league.json for logins, or GitHub for the cron) |
| Workers KV | 100,000 reads, 1,000 writes, 1,000 deletes a day; 1 GB | About 2 writes per login (rate limit count, then reset) and 1 per theme change |
| Workers Logs | 200,000 events a day, kept 3 days | Tiny. From Dec 1, 2026 these follow Cloudflare Observability pricing; a free account still can't be charged |
| GitHub Actions | Free for public repositories, no stated cap on minutes; 20 jobs at once; 1,000 API requests an hour per repository | About 2 minutes a day |
| GitHub Pages | 1 GB site; 100 GB a month of downloads (soft); 10 builds an hour (doesn't apply to sites deployed by an Actions workflow, like this one); 10-minute deploy timeout | Site about 1 MB; `league.json` 216 KB (36 KB compressed in transfer) |
| Repository size | About 1 GB recommended | 4.8 MB; each data commit adds a few KB |

The Cloudflare figures are estimates from the code: Claude's Cloudflare access couldn't read the
Worker's usage. The real numbers are in the Cloudflare dashboard under Workers & Pages →
`nbafantasy-api` → Metrics.

## How often updates could run

- **Cloudflare isn't the limit.** An update started every minute would use under 2% of the daily
  requests, and 4 of the 5 cron schedules are spare (e.g. a separate one for game nights).
- **GitHub isn't the limit either.** An update takes about a minute and a deploy about 30 seconds,
  so every 5–10 minutes is the most that makes sense. Every 15 minutes would grow the repository by
  roughly 300 MB a year, still under 1 GB.
- **ESPN is the real limit.** Its fantasy API is unofficial, has no published limit, and each update
  makes several requests. If ESPN starts refusing them, every update fails. Stay at **every 30
  minutes at most**, and only while games are on.

A setup that stays free: keep 7 AM and 3 PM, and add an update every 30 minutes from 7 PM to 1 AM
New York time on game nights, about 14 updates a day. It needs a second cron schedule in
`wrangler.toml` and a change to `UpdateTrigger`, which only acts at 7 and 15 today.

## Things to watch

- **The GitHub token the Worker uses expires** (`GITHUB_TOKEN` secret in Cloudflare, docs/SETUP.md
  step 6). When it does, on-time updates stop and only GitHub's unreliable schedule is left. Check
  its date in GitHub under Settings → Developer settings → Fine-grained tokens.
- **GitHub turns off scheduled workflows in a public repository after 60 days without activity.** The
  data commits should count as activity, and updates started by the Worker aren't affected.

## Sources

- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Workers pricing (KV, Workers Logs)](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- [Cloudflare Observability pricing](https://developers.cloudflare.com/observability/pricing/)
- [GitHub Actions billing and usage](https://docs.github.com/en/actions/concepts/billing-and-usage)
- [GitHub Actions usage limits](https://docs.github.com/en/actions/reference/usage-limits-billing-and-administration)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
