import {
  awayDays,
  canBook,
  checkinWindow,
  newCheckinCode,
  nextFeeChange,
  openSlots,
  shouldFlag,
  splitFee,
  viewingCredit,
  isFeeChoice,
} from './viewing-rules';

// Sat 13 Dec 2026, 10:00 Lagos = 09:00 UTC
const lagos = (iso: string) => new Date(iso + '+01:00');

describe('viewing rules', () => {
  it('splits the fee 90/10', () => {
    expect(splitFee(500_000)).toEqual({ hostKobo: 450_000, tucasaKobo: 50_000 });
    expect(splitFee(300_000)).toEqual({ hostKobo: 270_000, tucasaKobo: 30_000 });
    expect(splitFee(0)).toEqual({ hostKobo: 0, tucasaKobo: 0 });
  });

  it('lists the days a host is away, only where they usually have times and before the approval ends', () => {
    const hours = { from: '09:00', to: '17:00' };
    const schedule = {
      weeklyHours: [1, 2, 3].map((day) => ({ day, ...hours })),
      // Fri 11 (gone), Mon 14, Sat 19 (never has times), Wed 23 Dec (after the approval)
      blockedDates: ['2026-12-23', '2026-12-14', '2026-12-19', '2026-12-11'],
      daysAhead: 14,
      noticeHours: 12,
      perSlot: 1,
    } as Parameters<typeof awayDays>[0];
    const now = lagos('2026-12-13T10:00:00');
    expect(awayDays(schedule, now, lagos('2026-12-20T10:00:00'))).toEqual(['2026-12-14']);
    expect(awayDays(schedule, now, null)).toEqual(['2026-12-14', '2026-12-23']);
  });

  it('only allows the four fee choices', () => {
    expect(isFeeChoice(300_000)).toBe(true);
    expect(isFeeChoice(1_000_000)).toBe(false);
  });

  it('closes booking 12 hours before', () => {
    const now = lagos('2026-12-13T10:00:00');
    expect(canBook(lagos('2026-12-13T22:00:00'), now)).toBe(true);
    expect(canBook(lagos('2026-12-13T21:59:00'), now)).toBe(false);
  });

  it('opens check in 30 minutes before and closes at the end of the day', () => {
    const visit = lagos('2026-12-13T11:00:00');
    expect(checkinWindow(visit, lagos('2026-12-13T10:29:00'))).toBe('not_yet');
    expect(checkinWindow(visit, lagos('2026-12-13T10:30:00'))).toBe('open');
    expect(checkinWindow(visit, lagos('2026-12-13T23:59:00'))).toBe('open');
    expect(checkinWindow(visit, lagos('2026-12-14T00:00:01'))).toBe('closed');
  });

  it('makes 4-digit codes', () => {
    expect(newCheckinCode(() => 0.0042)).toBe('0042');
    expect(newCheckinCode(() => 0.7305)).toBe('7305');
  });

  it('takes off the smallest of paid, ₦5,000 and half the fee', () => {
    expect(viewingCredit([500_000], 5_500_000)).toBe(500_000);
    expect(viewingCredit([300_000, 300_000], 5_500_000)).toBe(500_000);
    expect(viewingCredit([200_000], 5_500_000)).toBe(200_000);
    expect(viewingCredit([500_000], 600_000)).toBe(300_000);
    expect(viewingCredit([], 5_500_000)).toBe(0);
  });

  it('flags 8 paid viewings with no rental', () => {
    expect(shouldFlag(8, false)).toBe(true);
    expect(shouldFlag(7, false)).toBe(false);
    expect(shouldFlag(12, true)).toBe(false);
  });

  it('limits fee changes to once a week', () => {
    const now = lagos('2026-12-13T10:00:00');
    expect(nextFeeChange(null, now)).toBeNull();
    expect(nextFeeChange(lagos('2026-12-10T10:00:00'), now)).toEqual(lagos('2026-12-17T10:00:00'));
    expect(nextFeeChange(lagos('2026-12-01T10:00:00'), now)).toBeNull();
  });

  it('lists open slots inside the hours, notice, approval and capacity', () => {
    const now = lagos('2026-12-12T10:00:00'); // Saturday
    const schedule = {
      weeklyHours: [{ day: 6, from: '10:00', to: '13:00' }], // Saturdays
      everyMinutes: 60,
      perSlot: 1,
      noticeHours: 12,
      daysAhead: 14,
      blockedDates: ['2026-12-26'],
    };
    const taken = new Map([[lagos('2026-12-19T11:00:00').getTime(), 1]]);
    const slots = openSlots(schedule, now, lagos('2026-12-31T00:00:00'), taken);
    expect(slots.map((d) => d.toISOString())).toEqual([
      lagos('2026-12-19T10:00:00').toISOString(),
      lagos('2026-12-19T12:00:00').toISOString(),
    ]);
  });
});
