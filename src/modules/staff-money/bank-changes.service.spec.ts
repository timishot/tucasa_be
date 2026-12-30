import { createHash } from 'crypto';
import { BankChange } from '@entities/staff/bank-change.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AccountCodesService } from '@/modules/payout-accounts/account-codes.service';
import { BankChangesService } from './bank-changes.service';

// Support is changing where Bisi is paid, and types the code Bisi reads out.
function make({ change = {}, zoneIds = ['yaba'], before = 0 }: any = {}) {
  const c: any = {
    id: 'c-1', userId: 'u-bisi', source: 'staff', bankName: 'GTBank', accountNumber: '0123456789', accountName: 'BISI ADE', why: 'New bank', status: 'code',
    codeSentAt: new Date(), codeHash: createHash('sha256').update('c-1:123456').digest('hex'), codeTries: 0, wrongCodes: 0, createdAt: new Date(), ...change,
  };
  const fits = (where: any) => Object.entries(where).every(([k, w]: any) => (w?.type === 'lessThan' ? c[k] < w.value : c[k] === w));
  const changes: any = {
    findOneBy: async () => ({ ...c }),
    findOne: async () => null,
    find: async () => [{ wrongCodes: c.wrongCodes }, { wrongCodes: before }],
    increment: async (where: any, column: string) => {
      const hit = fits(where);
      if (hit) c[column]++;
      return { affected: hit ? 1 : 0 };
    },
    update: async (where: any, set: any) => {
      const hit = typeof where === 'string' || fits(where);
      if (hit) Object.assign(c, set);
      return { affected: hit ? 1 : 0 };
    },
  };
  const person = { id: 'u-bisi', firstName: 'Bisi', lastName: 'Ade' };
  const ds: any = { getRepository: (e: any) => (e === BankChange ? changes : { findOneBy: async () => (e === Landlord ? { id: 'l-1', userId: 'u-bisi' } : person) }) };
  const approvals: any = { handle: jest.fn(), raise: jest.fn(async () => ({})) };
  const staff: any = { notYourZone: async () => new Error('not your zone'), log: jest.fn() };
  const paystack: any = { verifyBankAccount: jest.fn() };
  const items: any = { find: async () => ({ name: 'Bisi', zoneIds }) };
  const svc = new BankChangesService(ds, approvals, staff, paystack, {} as any, {} as any, new AccountCodesService(ds, { sendAgentNotice: jest.fn() } as any, {} as any), items);
  jest.spyOn(svc, 'view').mockResolvedValue({} as any);
  const me: any = { userId: 'u-staff', role: 'support', zoneIds: ['yaba'], headOfOps: false };
  return { svc, c, me, approvals, paystack, staff };
}

describe('Changing where someone is paid', () => {
  it('takes 5 guesses at a code, even all at once', async () => {
    const t = make();
    const tries = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => t.svc.confirm(t.me, 'c-1', String(200_000 + i))));
    expect(tries.filter((r: any) => r.reason.getResponse().code === 'WRONG_CODE')).toHaveLength(5);
    await expect(t.svc.confirm(t.me, 'c-1', '123456')).rejects.toThrow('Too many wrong codes');
    expect(t.approvals.raise).not.toHaveBeenCalled();
  });

  it('counts wrong codes from earlier the same day, whichever change they were for', async () => {
    const t = make({ before: 10 });
    await expect(t.svc.confirm(t.me, 'c-1', '123456')).rejects.toThrow('tomorrow');
    await expect(t.svc.start(t.me, { userId: 'u-bisi' } as any, undefined)).rejects.toThrow('tomorrow');
  });

  it('asks Finance once, and tells them how many codes were wrong', async () => {
    const t = make({ change: { wrongCodes: 2 } });
    await Promise.allSettled([t.svc.confirm(t.me, 'c-1', '123456'), t.svc.confirm(t.me, 'c-1', '123456')]);
    expect(t.approvals.raise).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(t.approvals.raise.mock.calls[0])).toContain('after 2 wrong codes');
    expect(t.c.status).toBe('waiting');
  });

  it("asks under the landlord's own page, so it's in their History", async () => {
    const t = make();
    await t.svc.confirm(t.me, 'c-1', '123456');
    expect(t.approvals.raise).toHaveBeenCalledWith(t.me, expect.objectContaining({ itemType: 'landlord', itemId: 'l-1' }));
  });

  it('writes down that another code was sent', async () => {
    const t = make({ change: { codeSentAt: new Date(Date.now() - 120_000) } });
    await t.svc.again(t.me, 'c-1');
    expect(t.staff.log).toHaveBeenCalledWith(t.me, expect.objectContaining({ did: 'Sent Bisi Ade another code for their payout account', itemType: 'landlord', itemId: 'l-1' }));
  });

  it('goes back to the code when Finance could not be asked', async () => {
    const t = make();
    t.approvals.raise.mockRejectedValueOnce(new Error('nobody can approve'));
    await expect(t.svc.confirm(t.me, 'c-1', '123456')).rejects.toThrow('nobody can approve');
    await t.svc.confirm(t.me, 'c-1', '123456');
    expect(t.c.status).toBe('waiting');
  });

  it("is refused for someone in another zone before the bank is asked", async () => {
    const t = make({ zoneIds: ['lekki'] });
    await expect(t.svc.start(t.me, { userId: 'u-bisi' } as any, undefined)).rejects.toThrow('not your zone');
    expect(t.paystack.verifyBankAccount).not.toHaveBeenCalled();
  });
});
