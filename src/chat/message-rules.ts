import { BadRequestException } from '@nestjs/common';

export const LONGEST_MESSAGE = 5000;
const MOST_FILES = 10;
const LONGEST_LINK = 2000;

type Attachment = { id: string; name: string; url: string; type: string; size: number };

const text = (x: unknown, most: number) => (typeof x === 'string' ? x.slice(0, most) : '');

/** What someone sent over the socket, checked: the usual request checks don't run there. */
export function tidyMessage(data: { content?: unknown; attachments?: unknown }): { content: string; attachments: Attachment[] } {
  const { content = '', attachments } = data ?? {};
  const files = attachments ?? [];
  if (typeof content !== 'string' || !Array.isArray(files)) throw new BadRequestException("That message couldn't be sent");
  if (content.length > LONGEST_MESSAGE) throw new BadRequestException(`Keep a message to ${LONGEST_MESSAGE.toLocaleString('en')} characters`);
  if (files.length > MOST_FILES) throw new BadRequestException(`Send up to ${MOST_FILES} files at a time`);
  if (!content.trim() && !files.length) throw new BadRequestException('Write a message first');
  return {
    content,
    attachments: files.map((f) => {
      if (typeof f?.url !== 'string' || !/^https?:\/\//i.test(f.url) || f.url.length > LONGEST_LINK) throw new BadRequestException("That file couldn't be sent");
      return { id: text(f.id, 100), name: text(f.name, 200), url: f.url, type: text(f.type, 100), size: Number(f.size) || 0 };
    }),
  };
}

/** Counts what each person does in a minute, across all their tabs. */
export class Pace {
  private seen = new Map<string, { from: number; n: number }>();

  constructor(private readonly most: number) {}

  /** False once they've done too much this minute. */
  take(userId: string, now = Date.now()): boolean {
    const s = this.seen.get(userId);
    if (!s || now - s.from >= 60_000) {
      this.seen.set(userId, { from: now, n: 1 });
      return true;
    }
    return ++s.n <= this.most;
  }

  forget(now = Date.now()) {
    for (const [id, s] of this.seen) if (now - s.from >= 60_000) this.seen.delete(id);
  }
}
