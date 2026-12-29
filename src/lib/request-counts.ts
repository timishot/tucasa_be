type Count = { key: string; count: number; lastRequest: number };

/** Longer than any real address of ours, with the internet address in front. */
const LONGEST_KEY = 200;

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
}
