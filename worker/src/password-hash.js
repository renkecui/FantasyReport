/**
 * Salted PBKDF2-SHA256 password hashes (WebCrypto), stored as "pbkdf2$<iterations>$<salt>$<hash>"
 * with base64url salt and hash. Used for per-team passwords (TeamCredentials) and by
 * scripts/team-password.mjs, which makes them.
 *
 * 10,000 iterations by default: team passwords are random (about 100 bits, from the script), so
 * stretching is only a second line of defense, and Workers' free plan allows 10 ms of CPU per
 * request. Each hash carries its own count, so it can be raised later; Workers refuse more than
 * 100,000.
 */
export class PasswordHash {
  static ITERATIONS = 10_000;
  static MAX_ITERATIONS = 100_000;
  static PREFIX = "pbkdf2";

  /** A new hash of `password` with a random 16-byte salt. */
  static async create(password, iterations = PasswordHash.ITERATIONS) {
    if (!Number.isInteger(iterations) || iterations < 1000 || iterations > PasswordHash.MAX_ITERATIONS) {
      throw new Error(`iterations must be 1000-${PasswordHash.MAX_ITERATIONS}`);
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await PasswordHash.#derive(password, salt, iterations);
    return [PasswordHash.PREFIX, iterations, PasswordHash.encode(salt), PasswordHash.encode(hash)].join("$");
  }

  /** True when `password` matches `stored`; false for a wrong password or a malformed hash. */
  static async verify(password, stored) {
    const parts = typeof stored === "string" ? stored.split("$") : [];
    if (parts.length !== 4 || parts[0] !== PasswordHash.PREFIX) return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > PasswordHash.MAX_ITERATIONS) return false;
    let salt, want;
    try {
      salt = PasswordHash.decode(parts[2]);
      want = PasswordHash.decode(parts[3]);
    } catch {
      return false;
    }
    if (salt.length < 8 || want.length !== 32) return false;
    const got = await PasswordHash.#derive(password, salt, iterations);
    return PasswordHash.sameBytes(got, want);
  }

  /** Compare without leaking where the bytes differ. */
  static sameBytes(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  static async #derive(password, salt, iterations) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
    return new Uint8Array(bits);
  }

  static encode(bytes) {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  static decode(text) {
    if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error("not base64url");
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  }
}
