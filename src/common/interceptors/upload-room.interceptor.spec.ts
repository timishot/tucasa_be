import { Subject } from 'rxjs';
import { MOST_AT_ONCE, MOST_EACH, UploadRoom } from './upload-room.interceptor';

const MB = 1024 * 1024;
/** Starts an upload that stays open until it's finished or fails. */
function send(room: UploadRoom, id: string, size?: number, { role = 'tenant', type = 'multipart/form-data; boundary=x' } = {}) {
  const work = new Subject<unknown>();
  const req = { headers: { 'content-type': type, ...(size !== undefined && { 'content-length': String(size) }) }, user: { id, role } };
  room.intercept({ getType: () => 'http', switchToHttp: () => ({ getRequest: () => req }) } as any, { handle: () => work }).subscribe({ error: () => undefined });
  return work;
}

describe('Room for uploads', () => {
  it('stops one person sending too much at once, and frees the room when one ends', () => {
    const room = new UploadRoom();
    const first = send(room, 'a', 100 * MB);
    expect(() => send(room, 'a', 40 * MB)).toThrow('Wait for your other files');
    send(room, 'b', 100 * MB);
    first.complete();
    const again = send(room, 'a', 100 * MB);
    again.error(new Error('gone'));
    expect(() => send(room, 'a', 100 * MB)).not.toThrow();
  });

  it('has a limit for everyone together', () => {
    const room = new UploadRoom();
    for (let i = 0; i < Math.floor(MOST_AT_ONCE / (100 * MB)); i++) send(room, `p${i}`, 100 * MB);
    expect(() => send(room, 'last', 100 * MB)).toThrow('busy');
  });

  it('turns away a request that is too big, but lets staff send a whole visit', () => {
    const room = new UploadRoom();
    expect(() => send(room, 'a', MOST_EACH.others + 1)).toThrow('too big');
    expect(() => send(room, 's', MOST_EACH.others + 1, { role: 'admin' })).not.toThrow();
  });

  it('counts one with no size as the most, and leaves other requests alone', () => {
    const room = new UploadRoom();
    send(room, 'a');
    expect(() => send(room, 'a', 1)).toThrow('Wait');
    expect(() => send(room, 'a', 500 * MB, { type: 'application/json' })).not.toThrow();
  });
});
