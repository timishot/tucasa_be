import { randomUUID } from 'node:crypto';
import { HttpException, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { corsOrigin } from '@/config/origins.config';
import { callServers } from './call-relay';
import { CallsService } from './calls.service';
import { ConversationService } from './conversation.service';
import { MessageService } from './message.service';

/** How long it rings before nobody has picked up. */
const RING_MS = 35_000;

type Call = {
  id: string;
  conversationId: string;
  caller: string;
  callee: string;
  callerSocket: string;
  /** Set once someone picks up. */
  calleeSocket?: string;
  answeredAt?: number;
  ringing?: NodeJS.Timeout;
};
type Why = 'ended' | 'declined' | 'no_answer' | 'cancelled' | 'taken' | 'lost';

/**
 * Puts two browsers through to each other over the chat connection. The sound itself never passes
 * through here. Calls being made are kept in memory: a restart ends them.
 */
@WebSocketGateway({ cors: { origin: corsOrigin, credentials: true, methods: ['GET', 'POST'] }, namespace: 'chat', transports: ['websocket', 'polling'] })
export class CallsGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(CallsGateway.name);
  private readonly calls = new Map<string, Call>();

  constructor(
    private readonly rules: CallsService,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
  ) {}

  @SubscribeMessage('call_start')
  start(@MessageBody() { conversationId }: { conversationId: string }, @ConnectedSocket() client: Socket) {
    return this.answering(async () => {
      const me = this.who(client);
      const servers = callServers(me);
      if (!servers) throw new HttpException("Calling isn't available yet. Send a message instead.", 503);
      const c = await this.conversations.findForParticipant(conversationId, me);
      await this.rules.assertMayCall(c, me);
      const [from, to] = c.participantOneId === me ? [c.participantOne, c.participantTwo] : [c.participantTwo, c.participantOne];
      // Nothing is awaited between these checks and keeping the call, so two people can't both get through.
      if (this.busy(me)) throw new HttpException("You're already on a call.", 409);
      if (this.busy(to.id)) throw new HttpException(`${to.name ?? 'They'} is on another call. Try again soon.`, 409);
      const call: Call = { id: randomUUID(), conversationId, caller: me, callee: to.id, callerSocket: client.id };
      this.calls.set(call.id, call);
      if (!(await this.server.in(`user:${to.id}`).fetchSockets()).length) {
        await this.finish(call, 'no_answer');
        throw new HttpException(`${to.name ?? 'They'} isn't on TuCasa right now. We've left a missed call in your chat.`, 409);
      }
      call.ringing = setTimeout(() => void this.finish(call, 'no_answer'), RING_MS);
      this.server.to(`user:${to.id}`).emit('call_incoming', { callId: call.id, conversationId, from: { name: from.name, image: from.image } });
      return { callId: call.id, servers };
    });
  }

  @SubscribeMessage('call_answer')
  answer(@MessageBody() { callId }: { callId: string }, @ConnectedSocket() client: Socket) {
    return this.answering(async () => {
      const me = this.who(client);
      const call = this.calls.get(callId);
      if (!call || call.callee !== me || call.answeredAt) throw new HttpException('This call has already ended.', 410);
      clearTimeout(call.ringing);
      call.answeredAt = Date.now();
      call.calleeSocket = client.id;
      // Stop it ringing in their other tabs.
      this.server.to(`user:${me}`).except(client.id).emit('call_ended', { callId, why: 'taken' satisfies Why });
      this.server.to(call.callerSocket).emit('call_accepted', { callId });
      return { servers: callServers(me) };
    });
  }

  /** Passes the browsers' connection details between the two of them, unread. */
  @SubscribeMessage('call_signal')
  signal(@MessageBody() { callId, data }: { callId: string; data: unknown }, @ConnectedSocket() client: Socket) {
    const call = this.calls.get(callId);
    if (!call?.calleeSocket) return;
    const other = client.id === call.callerSocket ? call.calleeSocket : client.id === call.calleeSocket ? call.callerSocket : null;
    if (other) this.server.to(other).emit('call_signal', { callId, data });
  }

  @SubscribeMessage('call_end')
  end(@MessageBody() { callId }: { callId: string }, @ConnectedSocket() client: Socket) {
    return this.answering(async () => {
      const me = this.who(client);
      const call = this.calls.get(callId);
      if (!call || (me !== call.caller && me !== call.callee)) return {};
      await this.finish(call, call.answeredAt ? 'ended' : me === call.caller ? 'cancelled' : 'declined');
      return {};
    });
  }

  handleDisconnect(client: Socket) {
    for (const call of this.calls.values()) if (client.id === call.callerSocket || client.id === call.calleeSocket) void this.finish(call, 'lost');
  }

  private busy(userId: string) {
    return [...this.calls.values()].some((c) => c.caller === userId || c.callee === userId);
  }

  /** Ends the call on both sides once, and leaves its line in the chat. */
  private async finish(call: Call, why: Why) {
    if (!this.calls.delete(call.id)) return;
    clearTimeout(call.ringing);
    const seconds = call.answeredAt ? Math.max(1, Math.round((Date.now() - call.answeredAt) / 1000)) : 0;
    this.server.to([`user:${call.caller}`, `user:${call.callee}`]).emit('call_ended', { callId: call.id, why, seconds });
    try {
      const message = await this.messages.recordCall(call.conversationId, call.caller, seconds);
      // To the one who called as "sent", so their unread count doesn't move.
      this.server.to(`user:${call.callee}`).emit('new_message', message);
      this.server.to(`user:${call.caller}`).emit('message_sent', message);
    } catch (e) {
      this.logger.error(`Call ${call.id} not written to the chat: ${(e as Error).message}`);
    }
  }

  private who(client: Socket): string {
    const id = client.data?.userId as string | undefined;
    if (!id) throw new HttpException('Log in to make calls.', 401);
    return id;
  }

  /** Every reply says whether it worked, and if not, why in words for the person. */
  private async answering<T extends object>(work: () => Promise<T>) {
    try {
      return { success: true as const, ...(await work()) };
    } catch (e) {
      if (!(e instanceof HttpException)) this.logger.error((e as Error).stack);
      return { success: false as const, error: e instanceof HttpException ? e.message : "The call didn't go through. Try again." };
    }
  }
}
