import { MoneyListService } from '@/modules/desk/money-list.service';
import { ActivityService } from '@/modules/staff-team/activity.service';
import { StaffService } from './staff.service';

const CHIOMA = '11111111-1111-4111-8111-111111111111';
const PAYOUT = '22222222-2222-4222-8222-222222222222';
const BOOKING = '33333333-3333-4333-8333-333333333333';
const DAY = 86_400_000;

const fits = (row: any, where: any): boolean =>
  Object.entries(where).every(([k, w]: any) => {
    if (w === undefined) return true;
    if (w?.type === 'arrayContains') return w.value.every((x: any) => row[k].includes(x));
    if (w?.type === 'in') return w.value.includes(row[k]);
    if (w?.type === 'isNull') return row[k] == null;
    if (w?.type === 'not') return !fits(row, { [k]: w.child });
    return row[k] === w;
  });

/** Ada from Finance, a log kept in a list, and a payout to Chioma the bank turned down. */
function make({ askedAt = null as Date | null, who = [{ userId: CHIOMA }] as any } = {}) {
  const ada: any = { userId: 'u-ada', role: 'finance', cityLead: false, headOfOps: false, zoneIds: [], user: { firstName: 'Ada', lastName: 'Obi' } };
  const rows: any[] = [];
  const all: any = new Proxy({}, { get: (_t, k) => (k === 'getManyAndCount' ? async () => [rows, rows.length] : k === 'then' ? undefined : () => all) });
  const logs: any = {
    insert: async (r: any) => void rows.push({ id: String(rows.length), createdAt: new Date(), ...r }),
    find: async ({ where }: any) => rows.filter((r) => [where].flat().some((w) => fits(r, w))),
    query: jest.fn(async () => (who instanceof Error ? Promise.reject(who) : who)),
    createQueryBuilder: () => all,
  };
  const staff = new StaffService({ find: async () => [ada] } as any, { find: async () => [] } as any, {} as any, {} as any, logs, {} as any);
  const payout = { id: PAYOUT, kind: 'landlord', step: 'failed', amountKobo: '142500000', userId: CHIOMA, name: 'Chioma Okonkwo', landlordId: 'l-1', askedAt, bookingReference: 'TC-48101', home: { title: 'Flat', zoneId: 'yaba' } };
  const notifications: any = { tell: jest.fn() };
  const money = new MoneyListService({ query: async () => [payout] } as any, staff, { seen: async () => null } as any, notifications);
  return { ada, rows, logs, staff, money, notifications, activity: new ActivityService(logs, staff) };
}

describe('The activity log', () => {
  it("shows a request for new bank details in the activity log and in the landlord's History", async () => {
    const t = make();
    await t.money.askForBank(t.ada, PAYOUT);
    const line = { did: 'Asked Chioma Okonkwo for new bank details', name: 'Ada Obi', role: 'Finance', itemType: 'allocation', itemId: PAYOUT };
    expect((await t.activity.list({ ...t.ada, role: 'super_admin' }, {})).items).toEqual([expect.objectContaining(line)]);
    expect(await t.staff.historyOf(t.ada, CHIOMA)).toEqual([expect.objectContaining(line)]);
    expect(await t.staff.historyOf(t.ada, BOOKING)).toEqual([]);
  });

  it('asks once a day, and again the next day', async () => {
    const today = make({ askedAt: new Date() });
    await expect(today.money.askForBank(today.ada, PAYOUT)).rejects.toThrow('already asked today');
    expect(today.notifications.tell).not.toHaveBeenCalled();
    expect(today.rows).toHaveLength(0);
    const next = make({ askedAt: new Date(Date.now() - DAY) });
    await next.money.askForBank(next.ada, PAYOUT);
    expect(next.notifications.tell).toHaveBeenCalledTimes(1);
  });

  it('works out who an entry is about from what it was done to', async () => {
    const t = make();
    await t.staff.log(t.ada, { did: 'Added a note', itemType: 'booking', itemId: BOOKING });
    expect(t.rows[0].about).toEqual([CHIOMA]);
  });

  it("keeps work on a home out of people's History", async () => {
    const t = make();
    await t.staff.log(t.ada, { did: 'Checked the new photos', itemType: 'home', itemId: BOOKING });
    expect(t.logs.query).not.toHaveBeenCalled();
    expect(t.rows[0].about).toEqual([]);
  });

  it('is still written when we could not find who it is about', async () => {
    const t = make({ who: new Error('gone') });
    await t.staff.log(t.ada, { did: 'Added a note', itemType: 'booking', itemId: BOOKING });
    expect(t.rows[0]).toMatchObject({ did: 'Added a note', about: [] });
  });

  it('keeps the role someone had, after their role changes', async () => {
    const t = make();
    await t.staff.log(t.ada, { did: 'Sent a payout', itemType: 'allocation', itemId: PAYOUT });
    t.rows.push({ ...t.rows[0], did: 'Something older', staffRole: null });
    t.ada.role = 'support';
    expect((await t.staff.historyOf(t.ada, CHIOMA)).map((l) => [l.role, l.covers])).toEqual([['Finance', null], ['Support', 'All cities']]);
  });

  it('says TuCasa did it when nobody did', async () => {
    const t = make();
    await t.staff.log(null, { did: 'Sent 3 payouts', itemType: 'money', itemId: 'batch', about: [CHIOMA, CHIOMA] });
    expect(await t.staff.historyOf(t.ada, CHIOMA)).toEqual([expect.objectContaining({ name: 'TuCasa', role: 'Automatic' })]);
  });

  it("hides what someone wrote to us, and other zones' work, from staff who can't open those", async () => {
    const t = make();
    await t.staff.log(t.ada, { did: 'Replied', itemType: 'help', itemId: BOOKING, zoneId: 'yaba' });
    await t.staff.log(t.ada, { did: 'Noted', itemType: 'booking', itemId: BOOKING, zoneId: 'lekki' });
    await t.staff.log(t.ada, { did: 'Suspended', itemType: 'user', itemId: CHIOMA, zoneId: 'lekki' });
    const sees = async (seat: object) => (await t.staff.historyOf({ ...t.ada, ...seat }, CHIOMA)).map((l) => l.did);
    expect(await sees({ role: 'support' })).toEqual(['Replied', 'Noted', 'Suspended']);
    expect(await sees({ role: 'read_only' })).toEqual(['Noted', 'Suspended']);
    expect(await sees({ role: 'ops', zoneIds: ['yaba'] })).toEqual(['Replied', 'Suspended']);
  });
});
