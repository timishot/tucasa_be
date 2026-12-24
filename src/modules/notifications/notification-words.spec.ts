import { noticeSubject, theHome, wants, whenInLagos } from './notification-words';

describe('notification words', () => {
  it('names a home by kind and area, never its street', () => {
    const home = { listingType: 'apartment', lga: 'Yaba', street: '12 Onike Street', address: '12 Onike Street, Yaba' };
    expect(theHome(home)).toBe('the flat in Yaba');
    expect(theHome({ listingType: 'mini_flat', lga: null })).toBe('the mini flat');
    expect(theHome(null)).toBe('the home');
  });

  it('gives times in Nigeria, whatever the server uses', () => {
    expect(whenInLagos(new Date('2025-12-17T09:20:00Z'))).toBe('Wed 17 Dec, 10:20am');
    expect(whenInLagos(new Date('2025-12-17T23:30:00Z'))).toBe('Thu 18 Dec, 12:30am');
    expect(whenInLagos(new Date('2025-12-17T11:00:00Z'))).toBe('Wed 17 Dec, 12:00pm');
  });

  it('follows the switches, and the usual choices until someone changes them', () => {
    const saved = JSON.stringify({ newMessage: { email: true, app: false } });
    expect(wants(null, 'newMessage', 'app')).toBe(true);
    expect(wants(null, 'newMessage', 'email')).toBe(false);
    expect(wants(saved, 'newMessage', 'app')).toBe(false);
    expect(wants(saved, 'newMessage', 'email')).toBe(true);
    expect(wants(saved, 'requestAnswered', 'sms')).toBe(true);
    expect(wants(saved, undefined, 'email')).toBe(true);
    expect(wants('not json', 'paymentReminder', 'sms')).toBe(true);
  });

  it('makes a short subject from the first sentence', () => {
    expect(noticeSubject({ text: 'Lami said yes. Pay by Wed 17 Dec, 10:20am.', fromName: 'Lami' })).toBe('Lami said yes');
    expect(noticeSubject({ text: 'Is the flat still free?', fromName: 'Sam' })).toBe('Sam: Is the flat still free?');
    expect(noticeSubject({ text: 'a'.repeat(200) })).toHaveLength(90);
  });
});
