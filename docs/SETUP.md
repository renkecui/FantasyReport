# Setup

How to get Fantasy Report running. The scheduled updates run on GitHub Actions; a computer is only
needed once, to get the ESPN cookies and copy a few values into GitHub. It takes about 15 minutes.

Back to the [README](../README.md) · See also [Architecture](ARCHITECTURE.md)

## What you need

- A computer with **Python 3.10 or newer** (check with `python3 --version` in a terminal), used once
- A **GitHub account** with this repository (public, for free GitHub Pages and Actions)
- Access to the **ESPN fantasy basketball league** in Chrome

## 1. Get the code

```bash
git clone https://github.com/renkecui/FantasyReport.git
cd FantasyReport
```

The other commands in this guide are run from this folder.

## 2. ESPN: add your league details and login cookies

A private league needs two cookies from your ESPN login.

1. In Chrome, open https://fantasy.espn.com while logged in.
2. Press **Cmd + Option + I** → **Application** tab → **Cookies** → `https://fantasy.espn.com`.
3. Copy the **Value** of `espn_s2` (a long string) and `SWID` (looks like `{ABCD-1234-...}`, keep the braces).
4. Create `config.json` in the project folder with this content:
   ```json
   {
     "league_id": 0,
     "title": "My League Fantasy Report",
     "espn_s2": "PASTE_espn_s2_HERE",
     "swid": "{PASTE-SWID-HERE}",
     "publish_site": false
   }
   ```
5. Fill in the values:

   | Key | What to put |
   |---|---|
   | `league_id` | The number after `leagueId=` in your league's URL |
   | `title` | Optional. The website's title (an older `sheet_title` key still works) |
   | `espn_s2`, `swid` | The two cookie values |
   | `publish_site` | `true` to publish the website on manual runs too; leave `false` until step 4 |

> [!WARNING]
> Keep `config.json` private. Anyone with these cookies can use your ESPN account.
> It is git-ignored and never committed.

## 3. Local setup (optional)

Only needed to run or change the update on a computer; the scheduled runs don't need it.

```bash
scripts/setup.sh
```

This:
1. Creates a private `.venv/` and installs the Python packages into it (nothing system-wide).
2. Turns on the pre-commit hook that blocks secrets from being committed.
3. Runs once without publishing, to check `config.json`: the website is built in `data/site/`.

## 4. Schedule the updates on GitHub Actions

The **Update league data** workflow (`.github/workflows/update.yml`) runs the update on GitHub's
servers: it fetches ESPN, puts `league.json` on the `data` branch and, when the data changed,
deploys the website. The Worker (step 5) starts it every 10 minutes from 9:00 AM to 2:30 AM New
York time; without the Worker, GitHub's own schedule runs it three times a day. It reads its
settings from repository secrets instead of `config.json`. It runs in two jobs so the ESPN cookies
and push access are never together: **build** has the cookies and only read access, and hands
`league.json` to **publish**, which can push to the `data` branch but has no cookies and installs
no packages.

1. **Website:** open the repository's **Settings → Pages**. Under **Build and deployment → Source**,
   choose **GitHub Actions**.
2. **Secrets:** open **Settings → Secrets and variables → Actions** and add these
   **repository secrets** (the values are in `config.json`):

   | Secret | Needed? | Value |
   |---|---|---|
   | `LEAGUE_ID` | **Yes** | `league_id` |
   | `ESPN_S2` | **Yes** (private league) | `espn_s2` |
   | `SWID` | **Yes** (private league) | `swid` (with the braces) |
   | `SITE_TITLE` | No | the website's title (default "The Boys Fantasy Report"; an older `SHEET_TITLE` secret still works) |

   The season isn't needed: each run asks ESPN which season is current. Until `LEAGUE_ID` is set, scheduled runs skip quietly.
3. **Check it:** open the **Actions** tab, pick **Update league data**, and click **Run workflow**.
   It should finish green, and the **publish** job's log should end with `Website data updated`
   (or `unchanged`).
   After a minute or two the site is at `https://<your-github-name>.github.io/FantasyReport/`.

> [!NOTE]
> The website is public to anyone with the link. It shows team names, stats and rosters exactly as
> ESPN has them (check that no team name is something private, such as an email address).
> It never includes `config.json`, cookies or IDs, and asks search engines not to list it.

Good to know:
- A failed run emails you (GitHub's default for scheduled workflows). Warnings, such as "couldn't read
  the NBA schedule", show on the run's summary page.
- GitHub often starts scheduled runs late (sometimes hours) or skips them, so its three daily tries
  are only a backup: with step 5's `GITHUB_TOKEN`, the Worker starts the updates on time and a try
  that finds an update in the last hour just stops. GitHub pauses scheduled workflows after 60 days
  without activity (e.g. the off-season); turn it back on in the Actions tab.
- Python packages are pinned with their hashes in `requirements.txt` (generated from
  `requirements.in`, which says how), and every action in `.github/workflows/` is pinned to a commit.
  Dependabot (`.github/dependabot.yml`) opens weekly pull requests to update them; let the Tests
  workflow pass before merging one.
- The site's code lives on `main` and its data on the `data` branch, which holds only `league.json`
  in a single commit that each update replaces. Nothing is added to `main`, so `git pull` only brings
  code. Any push that changes `web/` redeploys the site with the latest data.

## 5. (Optional) Turn on login and team themes (Cloudflare Worker)

Every team already has its own color on the website. To let people **log in** (their team + its
own password, or the shared league password) and **pick their team's color theme**, run the small API in `worker/` on
Cloudflare's free plan. Without it, login is hidden and every team keeps its default theme.
Everything below happens in a browser; the **Deploy Worker** workflow (`.github/workflows/worker.yml`)
tests and deploys `worker/` from GitHub.

1. Create a free account at https://dash.cloudflare.com/sign-up (no credit card needed). Under
   **Workers & Pages**, register a `workers.dev` subdomain when asked.
2. Put your account's ID (shown on the dashboard's **Account home**, or in the URL) into
   `account_id` in `worker/wrangler.toml`.
3. **Storage & Databases → KV → Create**: name it e.g. `LEAGUE_KV`, then copy its **ID** into the
   `[[kv_namespaces]]` `id` in `worker/wrangler.toml` (keep `binding = "KV"`).
4. **My Profile → API Tokens → Create Token**, template **Edit Cloudflare Workers**, for your account.
   Add it on GitHub as a secret of the `cloudflare` **environment**, so only the Worker's deploy
   job, and only from `main`, can read it:
   1. **Settings → Environments → New environment**, name it `cloudflare` (the **Deploy Worker**
      workflow already uses it; GitHub creates it on that workflow's first run if you haven't).
   2. In it, under **Deployment branches and tags**, choose **Selected branches and tags** and add
      the rule `main`.
   3. Still in it, **Environment secrets → Add environment secret**: `CLOUDFLARE_API_TOKEN`.

   **Already have a repository secret `CLOUDFLARE_API_TOKEN`?** It keeps working (an environment's
   job also sees repository secrets). Move it: do steps 1–3 with the same token (or a new one), run
   **Actions → Deploy Worker → Run workflow** to check it deploys, then delete the repository secret
   under **Settings → Secrets and variables → Actions**. From then on no other workflow can read it.
5. Commit and push `worker/wrangler.toml`, or run **Actions → Deploy Worker → Run workflow**. The run's
   log prints the Worker's address, like `https://nbafantasy-api.<your-name>.workers.dev`.
6. In Cloudflare, open **Workers & Pages → nbafantasy-api → Settings → Variables and Secrets** and add
   two values of type **Secret**:
   - `LEAGUE_PASSWORD`: what you give the league.
   - `TOKEN_SECRET`: any long random text (e.g. from a password manager's generator).
7. Put the Worker's address in `web/index.html`:
   `<meta name="nbafantasy-api" content="https://nbafantasy-api.<your-name>.workers.dev">`,
   then commit and push to `main`. The site redeploys, and from then on visitors see a
   login screen (username = their team name, password = the league password) before any league data.
8. **On-time updates:** GitHub often starts its scheduled runs hours late or skips them, so the Worker
   starts the update itself every 10 minutes from 9 AM to 2:30 AM New York time. On GitHub, open **Settings (your profile)
   → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
   - Repository access: **Only select repositories** → this repository.
   - Permissions: **Actions → Read and write** (nothing else).
   - Expiration: the end of the season or later.

   Copy the token and add it in Cloudflare (**nbafantasy-api → Settings → Variables and Secrets**) as
   a **Secret** named `GITHUB_TOKEN`. Without it, GitHub's own schedule still runs, just less reliably.
9. **Give each team its own password** (recommended; until you do, a team logs in with the league
   password, so anyone who knows it can log in as any team). On a computer with Node.js:
   ```
   cd worker && npm install && npx wrangler login
   node scripts/team-password.mjs "Team Name"
   ```
   It prints a random password for that team and a `npx wrangler kv key put --binding KV --remote
   'team-password:Team Name' 'pbkdf2$…'` command; run it as printed (single quotes, so the shell
   leaves the `$` alone) (it stores only a salted
   PBKDF2 hash in the Worker's KV) and give the password to the team. From then on the league
   password no longer works for that team, and the team is logged out everywhere. Run it again to
   change a team's password; `npx wrangler kv key delete --binding KV --remote "team-password:Team Name"`
   puts the team back on the league password. Use the team name exactly as on ESPN.

Good to know:
- Any push that changes `worker/` (or `web/themes.json`, `web/js/shared/`) redeploys the Worker. Deploys
  never touch its secrets.
- **Changing the league password**: edit `LEAGUE_PASSWORD` in the Worker's **Variables and Secrets**.
  Everyone is logged out. **Changing one team's password**: step 9 again; only that team is logged out.
- **Logging out one team everywhere** (e.g. a lost phone): raise its session version, from `worker/`:
  `npx wrangler kv key put --binding KV --remote "session-version:Team Name" 1` (then 2, 3, … next
  time). Its logins stop working within about a minute; other teams are untouched.
- **"Remember me"** keeps people logged in for 30 days, renewed while they keep using the site; without
  it, a login lasts 12 hours or until the browser closes. No login lasts past `SESSION_END` in
  `worker/wrangler.toml` (the end of the season); once that date has passed it no longer applies, so
  move it to the next season's end.
- Login is rate limited without using KV writes (Workers Rate Limiting, `[[ratelimits]]` in
  `worker/wrangler.toml`): 5 tries a minute per connection, and after 10 wrong passwords in a minute
  across the league the shared league password is turned off for 15 minutes (teams with their own
  password can still log in).
- **The GitHub token expires**: make a new one (step 8) and replace `GITHUB_TOKEN`. Until then the updates
  fall back to GitHub's schedule. The Worker's **Logs** show each start or refusal.
- The site's address is in `ALLOWED_ORIGINS` in `worker/wrangler.toml`; only that site can use the API.
- Worker tests run in the workflow. To work on it on a computer: `cd worker && npm install && npm test`;
  `./scripts/preview.sh` runs it locally together with the site ([PREVIEW.md](PREVIEW.md)).

---

## Everyday use

The scheduled runs need nothing from you. For a run by hand (needs step 3 on that computer):

| Task | Where / command |
|---|---|
| Update now | Actions tab → **Update league data** → **Run workflow** |
| See what happened | Actions tab → the run's log |
| Stop the scheduled updates | Actions tab → **Update league data** → **⋯ → Disable workflow** |
| Update from this computer | `python3 fantasy_update.py` |
| Build the website in `data/site/`, publish nothing | `python3 fantasy_update.py --no-site` |
| Publish a `league.json` built earlier (no ESPN) | `python3 fantasy_update.py --publish-file data/site/league.json` |
| Preview the website on this computer | `./scripts/preview.sh` ([PREVIEW.md](PREVIEW.md)) |

## Troubleshooting

Every failure is in the run's log, and a failed scheduled run emails you.

| The log says | Fix |
|---|---|
| `config.json not found and LEAGUE_ID not set` | Add the secrets (step 4). |
| `ESPN refused the request` / `ESPNAccessDenied` | The ESPN cookies expired. Get fresh ones (step 2) and update the `ESPN_S2` / `SWID` secrets. |
| `No matchups found` | Check `LEAGUE_ID` (the league may not have started its season yet). |
| `ESPN data looks wrong` | Usually ESPN is mid-update. The next run normally works. |
| `--login was removed` / `--excel was removed` | The Google Sheet is gone; use `--no-site` to build without publishing. |
| `Website publish failed` | Re-run the workflow. The **publish** job asks for write access itself, so the repository's default **Workflow permissions** can stay read-only. |
| `Hashes are required` / `THESE PACKAGES DO NOT MATCH THE HASHES` | `requirements.txt` was edited by hand. Regenerate it from `requirements.in` (the command is at its top). |
| **Deploy Worker** waits or says the branch isn't allowed | The `cloudflare` environment only deploys from `main` (step 5.4). |
| Site shows the README or an old version | Settings → Pages → Source must be **GitHub Actions**; check the **Deploy website** run in the Actions tab. |

## Moving from the Mac schedule

Older versions ran the update on a Mac with a launchd job (`scripts/install.sh`). Once the GitHub
workflow runs green (step 4), remove the Mac's job so both don't update:

```bash
scripts/remove-mac-schedule.sh
```

The Full Disk Access entry for Python that the old setup needed can also be removed in
**System Settings → Privacy & Security → Full Disk Access**.

## Moving from the Google Sheet

Older versions also replaced a shared Google Sheet on every run. That's gone: the website is the
only place the league data is shown. The old Sheet is left as it was (no longer updated). To clean up:

- Delete the `GOOGLE_TOKEN_JSON`, `GOOGLE_SHEET_ID` and `MY_TEAM_NAME` repository secrets
  (**Settings → Secrets and variables → Actions**). `SHEET_TITLE` still works as the site's title.
- On your computer, delete `credentials.json` and `data/token.json`, `data/sheet_id.txt`,
  `data/sync_state.json`, `data/Fantasy_Report.xlsx` and `data/backups/` (all git-ignored).
- Optionally, delete the Google Cloud project, or remove the app's access at
  https://myaccount.google.com/permissions.
