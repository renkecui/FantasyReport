import { HttpError } from "./http-error.js";
import { PasswordHash } from "./password-hash.js";

/**
 * Checks a team name + password and issues a session token. A team with its own password
 * (TeamCredentials) must use it; a team without one uses the shared league password.
 */
export class LoginService {
  /** deps: { password (league), credentials: TeamCredentials, sessions: Sessions, teams: LeagueTeams, guard: LoginGuard } */
  constructor({ password, credentials, sessions, teams, guard }) {
    this.password = password;
    this.credentials = credentials;
    this.sessions = sessions;
    this.teams = teams;
    this.guard = guard;
  }

  async login(body, visitor, nowSeconds = Math.floor(Date.now() / 1000)) {
    const team = typeof body.team === "string" ? body.team : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!team || !password) throw new HttpError(400, "Pick your team and enter your password.");
    if (password.length > 256) throw new HttpError(400, "That password is too long.");
    if (!(await this.guard.allowVisitor(visitor))) {
      throw new HttpError(429, "Too many attempts. Wait a minute and try again.");
    }
    if (!(await this.teams.names()).includes(team)) throw new HttpError(400, "That team isn't in the league.");

    const hash = await this.credentials.hash(team);
    let ok;
    if (hash) {
      ok = await PasswordHash.verify(password, hash);
    } else {
      if (await this.guard.leagueLocked()) {
        throw new HttpError(429, "Too many wrong passwords in the league. Try again in 15 minutes.");
      }
      ok = await LoginService.sameText(password, this.password);
    }
    if (!ok) {
      await this.guard.recordFailure(nowSeconds);
      throw new HttpError(401, "Wrong password.");
    }
    return this.sessions.issue(team, Boolean(body.remember), hash, nowSeconds);
  }

  /** Compare without leaking where the texts differ: compare their SHA-256 digests byte by byte. */
  static async sameText(a, b) {
    const digest = async s => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
    const [x, y] = await Promise.all([digest(a), digest(b)]);
    return PasswordHash.sameBytes(x, y);
  }
}
