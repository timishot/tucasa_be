import { canPay, opensOn, payBy, reminderDue, renewalStage, unsettled } from './renewal-rules';

const ENDS = '2027-12-31';
const at = (day: string) => new Date(`${day}T12:00:00Z`);

describe('when the tenant has to pay by', () => {
  it('is a month before the end for an offer made in good time', () => {
    expect(payBy(ENDS, at('2027-10-05')).toISOString()).toBe('2027-12-01T22:59:59.999Z');
  });
  it('leaves at least a week for a late offer', () => {
    expect(payBy(ENDS, at('2027-12-10')).toISOString()).toBe('2027-12-17T22:59:59.999Z');
  });
  it('never goes past the last day', () => {
    expect(payBy(ENDS, at('2027-12-29')).toISOString()).toBe('2027-12-31T22:59:59.999Z');
  });
});

describe('where a renewal stands', () => {
  const offered = { status: 'offered' as const, payBy: payBy(ENDS, at('2027-10-05')) };
  it('opens 90 days before the end', () => {
    expect(opensOn(ENDS)).toBe('2027-10-02');
    expect(renewalStage(null, ENDS, at('2027-10-01'))).toBe('early');
    expect(renewalStage(null, ENDS, at('2027-10-02'))).toBe('waiting');
  });
  it('lapses when nobody paid in time', () => {
    expect(renewalStage(offered, ENDS, at('2027-12-01'))).toBe('offered');
    expect(renewalStage(offered, ENDS, at('2027-12-02'))).toBe('lapsed');
    expect(canPay('lapsed')).toBe(false);
  });
  it('can still be paid while a price is being asked', () => {
    expect(canPay(renewalStage({ ...offered, status: 'price_asked' }, ENDS, at('2027-11-01')))).toBe(true);
  });
  it('is over once the year is, unless it was renewed', () => {
    expect(renewalStage(offered, ENDS, at('2028-01-01'))).toBe('ended');
    expect(renewalStage({ status: 'not_renewed', payBy: null }, ENDS, at('2028-01-01'))).toBe('ended');
    expect(renewalStage({ status: 'renewed', payBy: null }, ENDS, at('2028-01-01'))).toBe('renewed');
  });
  it('is settled once someone has decided', () => {
    expect(['waiting', 'offered', 'price_asked', 'lapsed'].every((s) => unsettled(s as never))).toBe(true);
    expect(['early', 'not_renewed', 'leaving', 'renewed', 'ended'].some((s) => unsettled(s as never))).toBe(false);
  });
});

describe('reminders', () => {
  it('go out once each at 90, 60 and 30 days', () => {
    expect(reminderDue(null, 91)).toBeNull();
    expect(reminderDue(null, 90)).toBe(90);
    expect(reminderDue(90, 75)).toBeNull();
    expect(reminderDue(90, 60)).toBe(60);
    expect(reminderDue(60, 30)).toBe(30);
    expect(reminderDue(30, 3)).toBeNull();
  });
  it('skip the ones that were missed', () => {
    expect(reminderDue(null, 45)).toBe(60);
    expect(reminderDue(90, 10)).toBe(30);
    expect(reminderDue(null, -1)).toBeNull();
  });
});
