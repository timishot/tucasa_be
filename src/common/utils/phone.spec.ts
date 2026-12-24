import { phoneOf } from './phone';

describe('phoneOf', () => {
  it('writes the same number one way', () => {
    for (const typed of ['08000000001', '0800 000 0001', '2348000000001', '+234 800-000-0001']) expect(phoneOf(typed)).toBe('+2348000000001');
  });
  it('keeps numbers from other countries', () => expect(phoneOf('+44 7700 900000')).toBe('+447700900000'));
  it("isn't fooled by something else", () => {
    for (const typed of ['', '0800', 'none', '8000000001']) expect(phoneOf(typed)).toBeNull();
  });
});
