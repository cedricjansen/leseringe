/**
 * NFR-SEC-007: a new code for the same address and purpose only after a waiting time. Kept per
 * address whether or not it has an account, so the waiting time reveals nothing. Held in memory:
 * a restart only shortens one wait, and the per-address rate limits still apply.
 */
export class Cooldown {
  private readonly last = new Map<string, number>();
  private readonly seconds: number;
  private readonly now: () => number;

  constructor(seconds: number, now: () => number = Date.now) {
    this.seconds = seconds;
    this.now = now;
  }

  /** Seconds left to wait, or 0, in which case the request is counted. */
  take(key: string): number {
    const now = this.now();
    const ms = this.seconds * 1000;
    for (const [k, at] of this.last) if (now - at >= ms) this.last.delete(k);
    const at = this.last.get(key);
    if (at !== undefined) return Math.ceil((ms - (now - at)) / 1000);
    this.last.set(key, now);
    return 0;
  }

  get waitSeconds(): number {
    return this.seconds;
  }
}
