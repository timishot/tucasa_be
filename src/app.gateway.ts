import {
  SubscribeMessage,
  WebSocketGateway,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({ cors: true })
export class AppGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private rooms = new Map<string, Set<string>>();
  @WebSocketServer() server: Server;

  handleConnection(client: Socket) {
    console.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
    for (const [room, clients] of this.rooms.entries()) {
      if (clients.has(client.id)) {
        clients.delete(client.id);
        client.leave(room);
        if (clients.size === 0) {
          this.rooms.delete(room);
        }
      }
    }
  }

  @SubscribeMessage('join-room')
  handleJoinRoom(
    @MessageBody() data: { room: string },
    @ConnectedSocket() client: Socket,
    callback?: (response: { isInitiator: boolean; error?: string }) => void,
  ) {
    const { room } = data;

    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set());
    }

    const clients = this.rooms.get(room);
    if (!clients) {
      callback?.({ isInitiator: false, error: 'Room not found' });
      return;
    }

    // Reject if room already full (2 participants max)
    if ((clients?.size || 0) >= 2) {
      callback?.({ isInitiator: false, error: 'Already in a call' });
      client.emit('room-full');
      return;
    }

    clients?.add(client.id);
    client.join(room);

    const isInitiator = clients?.size === 2;
    callback?.({ isInitiator });

    if (isInitiator) {
      // Notify the first peer that second joined
      client.to(room).emit('peer-joined');
    }
  }

  @SubscribeMessage('signal')
  handleSignal(
    @MessageBody() data: { room: string; payload: any },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      client.to(data.room).emit('signal', {
        socketId: client.id,
        payload: data.payload,
      });
    } catch (err) {
      console.error('Error in signal:', err);
      throw err;
    }
  }

  @SubscribeMessage('ice-candidate')
  handleIceCandidate(
    @MessageBody() data: any,
    @ConnectedSocket() client: Socket,
  ) {
    client.to(data.to).emit('ice-candidate', {
      candidate: data.candidate,
    });
  }
}
