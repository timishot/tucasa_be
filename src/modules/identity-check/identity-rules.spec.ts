import { idFileType } from '@/common/utils/file-type';
import { blockedMessage, reasonText } from './identity-rules';

describe('ID check rules', () => {
  it('says what is left before a tenant can go on', () => {
    expect(blockedMessage(['phone', 'id'], false, 'ask to book')).toBe('Confirm your phone and ID before you ask to book.');
    expect(blockedMessage(['email', 'phone', 'id'], false, 'pay')).toBe('Confirm your email, phone and ID before you pay.');
    expect(blockedMessage(['id'], true, 'pay')).toBe("We're still checking your ID. You can pay once it's done.");
  });

  it('names both names when they do not match', () => {
    const text = reasonText('name_mismatch', { accountName: 'Ada Okafor', nameOnId: 'Adaeze Okafor' });
    expect(text).toContain('Your ID says Adaeze Okafor, but your account says Ada Okafor.');
  });

  it('reads the real file type, not the name', () => {
    expect(idFileType(Buffer.from('%PDF-1.7'))?.ext).toBe('pdf');
    expect(idFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    expect(idFileType(Buffer.from('<html><script>'))).toBeNull();
  });
});
