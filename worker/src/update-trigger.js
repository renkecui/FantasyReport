/**
 * Starts the "Update league data" GitHub workflow every 10 minutes from 8 AM to 1:30 AM New York
 * time (the hours games and lineup changes happen).
 *
 * GitHub's own schedule often starts runs hours late or skips them, while Cloudflare's cron
 * triggers run on time. The cron in wrangler.toml fires every 10 minutes through the UTC hours that
 * cover this window in both winter (UTC-5) and summer (UTC-4); only the runs inside the window in New
 * York time start the workflow. Needs the GITHUB_TOKEN secret (docs/SETUP.md step 5); without it,
 * nothing happens.
 */
export class UpdateTrigger {
  static START = 8 * 60;          // 8:00 AM New York time, in minutes after midnight
  static END = 1 * 60 + 30;       // 1:30 AM the next night (inclusive)
  static WORKFLOW = "update.yml";
  static ZONE = "America/New_York";

  // The default calls the global fetch directly: on Cloudflare, calling it as a method of another
  // object (this.fetch(...)) throws "Illegal invocation".
  constructor(env, fetchFn = (url, init) => fetch(url, init)) {
    this.token = env.GITHUB_TOKEN || "";
    this.repo = env.GITHUB_REPO || "";
    this.fetchFn = fetchFn;
  }

  /** Minutes after midnight (0-1439) in New York at `date`. */
  static nyMinutes(date) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: UpdateTrigger.ZONE, hour: "numeric", minute: "numeric", hourCycle: "h23",
    }).formatToParts(date);
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    return get("hour") * 60 + get("minute");
  }

  /** Whether `date` is between 8:00 AM and 1:30 AM New York time. */
  static isDue(date) {
    const m = UpdateTrigger.nyMinutes(date);
    return m >= UpdateTrigger.START || m <= UpdateTrigger.END;
  }

  /** "started", "not due" or "no token"; throws if GitHub refuses (the Worker's logs show it). */
  async run(date = new Date()) {
    if (!UpdateTrigger.isDue(date)) return "not due";
    if (!this.token || !this.repo) {
      console.warn("GITHUB_TOKEN or GITHUB_REPO isn't set, so the league update wasn't started (docs/SETUP.md step 5).");
      return "no token";
    }
    const url = `https://api.github.com/repos/${this.repo}/actions/workflows/${UpdateTrigger.WORKFLOW}/dispatches`;
    const fetchFn = this.fetchFn;
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "nbafantasy-api",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    if (res.status !== 204) {
      throw new Error(`GitHub refused to start the league update (HTTP ${res.status}): ${await res.text()}`);
    }
    return "started";
  }
}
