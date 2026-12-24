import { Injectable } from '@nestjs/common';

/** Who has which chat open right now. One chat for each open page. */
@Injectable()
export class ChatViewers {
  private readonly open = new Map<string, { userId: string; conversationId: string }>();

  /** Gives back the chats whose viewers changed. */
  set(socketId: string, userId: string, conversationId: string | null): string[] {
    const before = this.open.get(socketId)?.conversationId ?? null;
    if (before === conversationId) return [];
    if (conversationId) this.open.set(socketId, { userId, conversationId });
    else this.open.delete(socketId);
    return [before, conversationId].filter((c): c is string => !!c);
  }

  isOpen(socketId: string, conversationId: string): boolean {
    return this.open.get(socketId)?.conversationId === conversationId;
  }

  of(conversationId: string): string[] {
    return [...new Set([...this.open.values()].filter((v) => v.conversationId === conversationId).map((v) => v.userId))];
  }
}
