import { LONGEST_MESSAGE, Pace, tidyMessage } from './message-rules';
import { allowRequest } from './socket-options';

describe('A chat message', () => {
  it('keeps the words, and only what we know about a file', () => {
    const file = { id: '1', name: 'tap.jpg', url: 'https://files.example.test/tap.jpg', type: 'image/jpeg', size: 10 };
    expect(tidyMessage({ content: 'Hello', attachments: [{ ...file, more: 'x' }] })).toEqual({ content: 'Hello', attachments: [file] });
    expect(tidyMessage({ content: 'Hello' }).attachments).toEqual([]);
  });

  it.each([
    ['too long', { content: 'a'.repeat(LONGEST_MESSAGE + 1) }],
    ['empty', { content: '  ' }],
    ['not text', { content: { a: 1 } }],
    ['files that are not a list', { content: 'Hi', attachments: 'x' }],
    ['too many files', { content: 'Hi', attachments: Array(11).fill({ url: 'https://a.test/b' }) }],
    ['a link that runs code', { content: 'Hi', attachments: [{ url: 'javascript:alert(1)' }] }],
    ['nothing at all', undefined as any],
  ])('refuses one that is %s', (_, data) => {
    expect(() => tidyMessage(data)).toThrow();
  });
});

describe('Pace', () => {
  it('counts each person on their own and starts again after a minute', () => {
    const p = new Pace(2);
    expect([p.take('ada', 0), p.take('ada', 1), p.take('ada', 2), p.take('bola', 2)]).toEqual([true, true, false, true]);
    expect(p.take('ada', 60_000)).toBe(true);
  });
});

describe('Who may open the chat connection', () => {
  const asks = (headers: object) => {
    let ok: boolean | undefined;
    allowRequest({ headers } as any, (_, yes) => (ok = yes));
    return ok;
  };
  it('is our own pages, and programs that are not a browser', () => {
    expect(asks({ origin: 'http://localhost:3000', host: 'localhost:3001' })).toBe(true);
    expect(asks({ host: 'localhost:3001' })).toBe(true);
    expect(asks({ origin: 'https://s3.dev.tucasa.local', host: 'api.dev.tucasa.local' })).toBe(false);
    expect(asks({ origin: 'null', host: 'api.dev.tucasa.local' })).toBe(false);
  });
});
