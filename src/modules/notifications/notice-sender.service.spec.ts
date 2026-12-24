import { Role } from '@database/entities';
import { NoticeSender, type Reader } from './notice-sender.service';

const reader = (over: Partial<Reader> = {}): Reader => ({ id: 'u-1', role: Role.TENANT, email: 'ada@example.com', notificationPrefs: null, phoneNumber: '+2348030000000', phoneNumberVerified: true, ...over });
const make = (canText = true) => {
  const mail = { sendAgentNotice: jest.fn().mockResolvedValue(undefined) };
  const sms = { canText, text: jest.fn().mockResolvedValue(undefined) };
  return { mail, sms, sender: new NoticeSender(mail as never, sms as never) };
};
const answered = { key: 'answered:1', text: 'Lami said yes. Pay by Wed.', fromName: 'Lami', setting: 'requestAnswered' as const, link: { label: 'See options', href: '/tenant/booking/confirmation/1' } };

describe('Sending a notice', () => {
  it('emails and texts by default, with a link to the right page', async () => {
    const { mail, sms, sender } = make();
    await sender.send(reader(), answered);
    expect(mail.sendAgentNotice).toHaveBeenCalledWith('ada@example.com', 'Lami said yes', expect.any(Array), { url: expect.stringMatching(/\/tenant\/booking\/confirmation\/1$/), label: 'See options' }, undefined, true);
    expect(sms.text).toHaveBeenCalledWith('+2348030000000', expect.stringContaining('Lami said yes'));
  });

  it('follows the switches', async () => {
    const { mail, sms, sender } = make();
    await sender.send(reader({ notificationPrefs: JSON.stringify({ requestAnswered: { email: false, sms: false } }) }), answered);
    expect(mail.sendAgentNotice).not.toHaveBeenCalled();
    expect(sms.text).not.toHaveBeenCalled();
  });

  it('never texts a number we have not checked, or before texting is set up', async () => {
    const off = make(false);
    await off.sender.send(reader(), answered);
    expect(off.sms.text).not.toHaveBeenCalled();
    const on = make();
    await on.sender.send(reader({ phoneNumberVerified: false }), answered);
    expect(on.sms.text).not.toHaveBeenCalled();
  });

  it('leaves alone what was already emailed, and survives a mail failure', async () => {
    const { mail, sms, sender } = make();
    await sender.send(reader(), { ...answered, emailed: true });
    expect(mail.sendAgentNotice).not.toHaveBeenCalled();
    mail.sendAgentNotice.mockRejectedValueOnce(new Error('down'));
    await expect(sender.send(reader(), answered)).resolves.toBeUndefined();
    expect(sms.text).toHaveBeenCalledTimes(1);
  });
});
