import { PasswordHash } from "./password-hash.js";

/**
 * Each team's own password, kept in Workers KV as a PBKDF2 hash under "team-password:<team>"
 * (made with scripts/team-password.mjs). A team without one still logs in with the shared
 * LEAGUE_PASSWORD, so turning this on locks nobody out.
 *
 * KV rather than one Worker secret holding every hash: a secret can't be read back, so changing one
 * team would mean retyping all of them, while a KV key per team is set or removed on its own with
 * one `wrangler kv key put` and no redeploy. Only hashes of random passwords are stored there.
 */
export class TeamCredentials {
  static PREFIX = "team-password:";

  constructor(kv) {
    this.kv = kv;
  }

  static key(team) { return TeamCredentials.PREFIX + team; }

  /** The team's stored hash, or null when it uses the league password. */
  async hash(team) {
    const value = await this.kv.get(TeamCredentials.key(team));
    return value ? value.trim() : null;
  }

  /**
   * A short tag of the team's current password (or "league" without one). Tokens carry it, so
   * setting or changing a team's password logs that team out everywhere.
   */
  static async fingerprint(hash) {
    if (!hash) return "league";
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hash)));
    return PasswordHash.encode(digest.slice(0, 9));
  }
}
