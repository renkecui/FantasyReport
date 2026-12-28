/**
 * Each team's session version, in Workers KV under "session-version:<team>" (0 when unset).
 * Tokens carry the version they were issued with; raising it logs that team out everywhere
 * (within about a minute, KV's cache time):
 *   npx wrangler kv key put --binding KV --remote "session-version:<team>" 1
 */
export class SessionVersions {
  static PREFIX = "session-version:";

  constructor(kv) {
    this.kv = kv;
  }

  static key(team) { return SessionVersions.PREFIX + team; }

  async get(team) {
    const n = Number(await this.kv.get(SessionVersions.key(team)));
    return Number.isFinite(n) ? n : 0;
  }
}
