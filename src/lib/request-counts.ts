type Count = { key: string; count: number; lastRequest: number };

/** Longer than any real address of ours, with the internet address in front. */
const LONGEST_KEY = 200;
/** What better-auth writes in place of an internet address when a request has none. */
const NO_ADDRESS = 'no-trusted-ip|';

/**
 * Where better-auth keeps how many requests each internet address made. Its own list grows for
 * as long as the server runs, so this one drops whoever has been quiet longest once it is full.
 */
export class RequestCounts {
  private readonly counts = new Map<string, Count>();

  constructor(private readonly most = 20_000) {}

  get size() {
    return this.counts.size;
  }

  async get(key: string): Promise<Count | undefined> {
    return this.counts.get(key);
  }

  async set(key: string, count: Count): Promise<void> {
    if (key.length > LONGEST_KEY) return;
    // Added again at the end, so the first in the list is always the quietest.
    this.counts.delete(key);
    this.counts.set(key, count);
    if (this.counts.size > this.most) this.counts.delete(this.counts.keys().next().value!);
  }

  /** Counts one more request, unless that's over the limit. `window` is in seconds. */
  async consume(key: string, { window, max }: { window: number; max: number }): Promise<{ allowed: boolean; retryAfter: number | null }> {
    // The website's own server asks who is logged in, for everyone at once, so it can't share one limit.
    if (key.startsWith(NO_ADDRESS)) return { allowed: true, retryAfter: null };
    const now = Date.now();
    // Nothing here waits, so requests sent at the same moment are all counted.
    const saved = this.counts.get(key);
    const last = saved && now - saved.lastRequest < window * 1000 ? saved : undefined;
    if (last && last.count >= max) return { allowed: false, retryAfter: Math.ceil((last.lastRequest + window * 1000 - now) / 1000) };
    void this.set(key, { key, count: (last?.count ?? 0) + 1, lastRequest: now });
    return { allowed: true, retryAfter: null };
  }
}
