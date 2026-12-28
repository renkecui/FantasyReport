/**
 * Slows down password guessing without a KV write per attempt:
 *  - Per connection: the LOGIN_IP_LIMIT rate-limit binding (wrangler.toml) allows a few tries a
 *    minute per IP address (per /64 network for IPv6, which one person usually holds whole).
 *  - League-wide: every wrong password counts against the LOGIN_FAILURE_LIMIT binding. When that
 *    is used up, one KV key ("login-lockout", 15 minutes) turns off the shared league password
 *    for everyone. Teams with their own password still log in. At most one KV write per lockout.
 * The bindings count per Cloudflare location and are approximate; the lockout key holds everywhere.
 */
export class LoginGuard {
  static LOCK_KEY = "login-lockout";
  static LOCK_SECONDS = 15 * 60;

  /** deps: { ipLimit, failureLimit: rate-limit bindings ({ limit({ key }) -> { success } }), kv } */
  constructor({ ipLimit, failureLimit, kv }) {
    this.ipLimit = ipLimit;
    this.failureLimit = failureLimit;
    this.kv = kv;
  }

  /** False when this connection has tried too often. */
  async allowVisitor(ip) {
    const { success } = await this.#binding(this.ipLimit).limit({ key: LoginGuard.visitorKey(ip) });
    return success;
  }

  /** True while the league password is locked after too many wrong passwords. */
  async leagueLocked() {
    return Boolean(await this.kv.get(LoginGuard.LOCK_KEY));
  }

  /** Count a wrong password; lock the league password when there have been too many. */
  async recordFailure(nowSeconds = Math.floor(Date.now() / 1000)) {
    const { success } = await this.#binding(this.failureLimit).limit({ key: "league" });
    if (success || (await this.leagueLocked())) return;
    await this.kv.put(LoginGuard.LOCK_KEY, String(nowSeconds), { expirationTtl: LoginGuard.LOCK_SECONDS });
  }

  #binding(b) {
    if (!b || typeof b.limit !== "function") {
      throw new Error("The LOGIN_IP_LIMIT and LOGIN_FAILURE_LIMIT rate-limit bindings must be set (wrangler.toml)");
    }
    return b;
  }

  /** The rate-limit key for an address: IPv4 as is, IPv6 cut to its /64 network. */
  static visitorKey(ip) {
    const text = String(ip || "unknown").trim().toLowerCase();
    if (!text.includes(":")) return text;
    const [head, tail = ""] = text.split("::");
    const left = head ? head.split(":") : [];
    const right = text.includes("::") && tail ? tail.split(":") : [];
    const groups = text.includes("::")
      ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
      : left;
    return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
  }
}
