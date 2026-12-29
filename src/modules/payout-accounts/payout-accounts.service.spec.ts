import { createHash } from 'crypto';
import { Users } from '@database/entities';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { BankChange } from '@entities/staff/bank-change.entity';
import { AccountCodesService } from './account-codes.service';
import { PayoutAccountsService } from './payout-accounts.service';

const fits = (row: any, where: any) =>
  Object.entries(where).every(([k, w]: any) =>
    w?.type === 'isNull' ? row[k] == null : w?.type === 'lessThan' ? row[k] < w.value : w?.type === 'moreThan' || w?.type === 'moreThanOrEqual' ? row[k] >= w.value : row[k] === w,
  );

// Bisi is a landlord, already paid to an old account.
function make({ role = 'landlord', account = '1111111111' as string | null, changes = [] as any[] } = {}) {
  const user: any = { id: 'u-bisi', role, email: 'bisi@example.com' };
  const landlord: any = { userId: 'u-bisi', payoutAccountNumber: account, payoutBankCode: account && '011', payoutRecipientCode: 'RCP_old' };
  const agent: any = { userId: 'u-bisi', payoutAccountNumber: null, payoutRecipientCode: null };
  const rows = new Map<any, any[]>([[BankChange, changes], [Landlord, [landlord]], [AgentProfile, [agent]], [Users, [user]]]);
  const change = (e: any, where: any, set: any) => {
    const hit = rows.get(e)!.filter((r) => fits(r, typeof where === 'string' ? { id: where } : where));
    hit.forEach((r) => Object.assign(r, set));
    return { affected: hit.length };
  };
  const repo = (e: any) => ({
    find: async ({ where }: any) => rows.get(e)!.filter((r) => fits(r, where)),
    findOneBy: async (where: any) => { const r = rows.get(e)!.find((x) => fits(x, where)); return r ? { ...r } : null; },
    findOneByOrFail: async (where: any) => rows.get(e)!.find((x) => fits(x, where)),
    existsBy: async (where: any) => rows.get(e)!.some((x) => fits(x, where)),
    update: async (where: any, set: any) => change(e, where, set),
    increment: async (where: any, column: string) => {
      const hit = rows.get(e)!.filter((r) => fits(r, where));
      hit.forEach((r) => r[column]++);
      return { affected: hit.length };
    },
  });
  const em: any = {
    update: async (e: any, where: any, set: any) => change(e, where, set),
    create: (_: any, x: any) => ({ status: 'code', codeTries: 0, wrongCodes: 0, codeSentAt: null, createdAt: new Date(), ...x }),
    save: async (x: any) => (changes.push(Object.assign(x, { id: `c-${changes.length + 1}` })), { ...x }),
    query: async () => [{ until: new Date(Date.now() + 86_400_000) }],
  };
  // One at a time, and undone when it throws, as the database would.
  let turn: Promise<unknown> = Promise.resolve();
  const transaction = (work: any) => (turn = turn.catch(() => undefined).then(() => attempt(work)));
  const attempt = async (work: any) => {
    const before = [...rows.values()].map((list) => list.map((r) => [r, { ...r }]));
    return work(em).catch((err: any) => { before.flat().forEach(([r, was]) => Object.assign(r, was)); throw err; });
  };
  const ds: any = { getRepository: repo, transaction, manager: em };
  const mail: any = { sendAgentNotice: jest.fn(async () => undefined) };
  const paystack: any = { verifyBankAccount: jest.fn(async (accountNumber: string, bankCode: string) => ({ bankName: 'GTBank', bankCode, accountNumber, accountName: 'BISI ADE' })) };
  const svc = new PayoutAccountsService(ds, new AccountCodesService(ds, mail, { canText: false } as any), paystack, mail);
  const code = () => /code is (\d{6})/.exec(mail.sendAgentNotice.mock.calls.filter((c: any) => c[1].startsWith('Your code')).at(-1)[2][0])![1];
  return { svc, user, landlord, agent, changes, mail, paystack, code };
}
const NEW = { accountNumber: '0123456789', bankCode: '058' };
const wrongOf = (code: string) => (code === '999999' ? '999998' : '999999');

describe('Changing your own payout account', () => {
  it('changes nothing until the code is typed in', async () => {
    const t = make();
    const asked = await t.svc.start(t.user, NEW);
    expect(t.landlord.payoutAccountNumber).toBe('1111111111');
    expect(JSON.stringify(asked)).not.toContain(t.code());
    await expect(t.svc.confirm(t.user, asked.id, wrongOf(t.code()))).rejects.toThrow("isn't right");
    expect(t.landlord.payoutAccountNumber).toBe('1111111111');
  });

  it('saves the account, starts the 24 hours and emails them, once', async () => {
    const t = make();
    const { id } = await t.svc.start(t.user, NEW);
    const code = t.code();
    const both = await Promise.allSettled([t.svc.confirm(t.user, id, code), t.svc.confirm(t.user, id, code)]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(t.landlord).toMatchObject({ payoutAccountNumber: '0123456789', payoutBankCode: '058', payoutRecipientCode: null });
    expect(t.changes[0]).toMatchObject({ status: 'approved', source: 'owner', confirmedAt: expect.any(Date) });
    expect(t.mail.sendAgentNotice.mock.calls.filter((c: any) => c[1] === 'Your payout account has changed')).toHaveLength(1);
  });

  it("changes an agent's own account, not a landlord's", async () => {
    const t = make({ role: 'agent' });
    const { id } = await t.svc.start(t.user, NEW);
    await t.svc.confirm(t.user, id, t.code());
    expect(t.agent.payoutAccountNumber).toBe('0123456789');
    expect(t.landlord.payoutAccountNumber).toBe('1111111111');
  });

  it('takes 5 guesses, even all at once, then not the right code either', async () => {
    const t = make();
    const { id } = await t.svc.start(t.user, NEW);
    const tries = await Promise.allSettled(Array.from({ length: 12 }, () => t.svc.confirm(t.user, id, wrongOf(t.code()))));
    expect(tries.filter((r: any) => r.reason.getResponse().code === 'WRONG_CODE')).toHaveLength(5);
    await expect(t.svc.confirm(t.user, id, t.code())).rejects.toThrow('Too many wrong codes');
  });

  it("can't confirm someone else's change, or one Support started", async () => {
    const t = make({ changes: [{ id: 'c-staff', userId: 'u-bisi', source: 'staff', status: 'code', createdAt: new Date() }] });
    const code = '123456';
    t.changes[0].codeHash = createHash('sha256').update(`c-staff:${code}`).digest('hex');
    await expect(t.svc.confirm(t.user, 'c-staff', code)).rejects.toThrow('has ended');
    t.changes[0].source = 'owner';
    await expect(t.svc.confirm({ ...t.user, id: 'u-ada' }, 'c-staff', code)).rejects.toThrow('has ended');
  });

  it('waits while Finance looks at another change', async () => {
    const t = make({ changes: [{ id: 'c-9', userId: 'u-bisi', source: 'staff', status: 'waiting', wrongCodes: 0, createdAt: new Date() }] });
    await expect(t.svc.start(t.user, NEW)).rejects.toThrow('already waiting');
  });
});

describe('An account staff add at a visit', () => {
  const BANK = { ...NEW, bankName: 'GTBank', accountName: 'BISI ADE' };

  it("isn't theirs until the landlord's code is read out", async () => {
    const t = make({ account: null });
    await t.svc.askAtVisit('u-bisi', BANK, 'u-staff');
    expect(t.landlord.payoutAccountNumber).toBeNull();
    expect(await t.svc.openAtVisit('u-bisi')).toMatchObject({ last4: '6789' });
    await t.svc.confirmAtVisit('u-bisi', t.code());
    expect(t.landlord.payoutAccountNumber).toBe('0123456789');
    expect(t.changes[0].source).toBe('visit');
  });

  it('never replaces an account they added themselves meanwhile', async () => {
    const t = make({ account: null });
    await t.svc.askAtVisit('u-bisi', BANK, 'u-staff');
    t.landlord.payoutAccountNumber = '2222222222';
    await expect(t.svc.confirmAtVisit('u-bisi', t.code())).rejects.toThrow('already have an account');
    expect(t.landlord.payoutAccountNumber).toBe('2222222222');
    expect(t.changes[0].status).toBe('code');
  });
});
