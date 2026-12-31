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
