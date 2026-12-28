import { TeamCredentials } from "./team-credentials.js";

/**
 * Issues, checks and renews session tokens. A token's payload:
 *   { team, iat, exp, r (remember me), v (the team's session version), c (its password's tag) }
 * "Remember me" lasts 30 days and slides: once half of it has passed, GET /me hands out a fresh one.
 * Without it a login lasts 12 hours. Never past SESSION_END while that date is still ahead.
 * A token stops working when the team's session version changes or its password is set or changed.
 */
export class Sessions {
  static SHORT_SECONDS = 12 * 60 * 60;
  static LONG_SECONDS = 30 * 24 * 60 * 60;

  /** deps: { tokens: SessionToken, teams: LeagueTeams, credentials: TeamCredentials, versions: SessionVersions, sessionEnd } */
  constructor({ tokens, teams, credentials, versions, sessionEnd }) {
    this.tokens = tokens;
    this.teams = teams;
    this.credentials = credentials;
    this.versions = versions;
    this.sessionEnd = sessionEnd;  // e.g. "2027-07-01"
  }

  /** A new token for `team`. hash = the team's stored password hash (null = league password). */
  async issue(team, remember, hash, nowSeconds) {
    const v = await this.versions.get(team);
    const c = await TeamCredentials.fingerprint(hash);
    const exp = this.expiry(remember, nowSeconds);
    const token = await this.tokens.sign({ team, iat: nowSeconds, exp, r: remember, v, c });
    return { token, team, exp };
  }

  /** The token's payload if it is valid now, else null. */
  async verify(token, nowSeconds = Math.floor(Date.now() / 1000)) {
    const p = await this.tokens.verify(token, nowSeconds);
    if (!p || typeof p.team !== "string" || typeof p.iat !== "number" || typeof p.c !== "string") return null;
    const [names, version, hash] = await Promise.all([
      this.teams.names(), this.versions.get(p.team), this.credentials.hash(p.team)]);
    if (!names.includes(p.team) || p.v !== version) return null;
    if (p.c !== (await TeamCredentials.fingerprint(hash))) return null;
    return p;
  }

  /** { token, exp } for a "Remember me" token past half its life, or null when it needn't change. */
  async renew(payload, nowSeconds = Math.floor(Date.now() / 1000)) {
    if (!payload.r || nowSeconds < payload.iat + (payload.exp - payload.iat) / 2) return null;
    const exp = this.expiry(true, nowSeconds);
    if (exp <= payload.exp) return null;  // capped by SESSION_END: nothing to gain
    const token = await this.tokens.sign({ ...payload, iat: nowSeconds, exp });
    return { token, exp };
  }

  /** When a session started now ends: 12 hours or 30 days, cut short at SESSION_END if it's ahead. */
  expiry(remember, nowSeconds) {
    const exp = nowSeconds + (remember ? Sessions.LONG_SECONDS : Sessions.SHORT_SECONDS);
    const end = Math.floor(Date.parse(this.sessionEnd || "") / 1000);
    return end > nowSeconds ? Math.min(exp, end) : exp;
  }
}
