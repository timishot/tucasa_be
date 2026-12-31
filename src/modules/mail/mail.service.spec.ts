import { Logger } from '@nestjs/common';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { MailService } from './mail.service';

/** A mail server that offers no encryption. It keeps every line it is sent. */
function plainMailServer() {
  const lines: string[] = [];
  const server = createServer((s) => {
    s.write('220 test\r\n');
    s.on('error', () => undefined);
    s.on('data', (d) => {
      const line = d.toString().trim();
      lines.push(line);
      s.write(/^STARTTLS/i.test(line) ? '502 not here\r\n' : line === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n');
    });
  });
  return new Promise<{ server: Server; port: number; lines: string[] }>((done) =>
    server.listen(0, '127.0.0.1', () => done({ server, port: (server.address() as AddressInfo).port, lines })),
  );
}

it('never sends a code, or our own password, over a connection that is not encrypted', async () => {
  const { server, port, lines } = await plainMailServer();
  const settings: Record<string, unknown> = { 'mail.host': '127.0.0.1', 'mail.port': port, 'mail.secure': false, 'mail.user': 'us', 'mail.password': 'test-only', 'mail.from': 'TuCasa <noreply@example.test>' };
  const mail = new MailService({ get: (k: string) => settings[k] } as never);
  await expect(mail.sendCodeEmail('ada@example.test', '123456', 'login', 10)).rejects.toThrow();
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((l) => /^(AUTH|MAIL|RCPT|DATA)|123456/i.test(l))).toEqual([]);
  (mail as unknown as { transporter: { close(): void } }).transporter.close();
  server.close();
});

it.each([['sent', '250 ok'], ['refused', '550 <ada@example.test> has no mailbox here']])('keeps the address out of the logs when an email is %s', async (_, answer) => {
  const said: string[] = [];
  const watch = [
    ...(['log', 'warn', 'error'] as const).map((k) => jest.spyOn(Logger.prototype, k).mockImplementation((...a: unknown[]) => void said.push(a.join(' ')))),
    ...([process.stdout, process.stderr] as const).map((out) => jest.spyOn(out, 'write').mockImplementation((text) => (said.push(String(text)), true))),
  ];
  const mail = new MailService({ get: (k: string) => ({ 'mail.host': '127.0.0.1', 'mail.port': 9, 'mail.from': 'noreply@example.test' })[k] } as never);
  const transporter = { sendMail: jest.fn(async () => {
    if (answer.startsWith('550')) throw new Error(answer);
    return { messageId: 'm-1', accepted: ['ada@example.test'], rejected: [] };
  }) };
  Object.assign(mail, { transporter });
  const failed = await mail.sendPasswordResetEmail('ada@example.test', 'https://example.test/reset').then(() => null, (e: Error) => e.message);
  watch.forEach((w) => w.mockRestore());
  expect(said.join('\n')).toContain(failed ? 'has no mailbox here' : 'Email sent: messageId=m-1 accepted=1 rejected=0');
  expect(`${said.join('\n')} ${failed}`).not.toContain('ada@');
});
