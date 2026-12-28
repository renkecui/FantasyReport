/** A stand-in for a Workers rate-limit binding: `limit` calls per key, never resetting. */
export class FakeRateLimit {
  constructor(limit) { this.max = limit; this.counts = new Map(); this.keys = []; }
  async limit({ key }) {
    this.keys.push(key);
    const n = this.counts.get(key) ?? 0;
    if (n >= this.max) return { success: false };
    this.counts.set(key, n + 1);
    return { success: true };
  }
}
