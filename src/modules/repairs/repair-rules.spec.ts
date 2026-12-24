import { RepairStatus } from '@entities/repair/repair.entity';
import { endOfLagosDay, repairStage, repairTitle, replyBy, whatIsDue } from './repair-rules';

const HOUR = 3_600_000;
const start = new Date('2027-03-09T07:10:00Z');
const after = (hours: number) => new Date(start.getTime() + hours * HOUR);
const repair = (o: Partial<Parameters<typeof whatIsDue>[0]> = {}) => ({
  urgent: true,
  status: RepairStatus.OPEN,
  waitingSince: start,
  reminders: 0,
  replyDate: null,
  opsSince: null,
  fixedAt: null,
  ...o,
});

describe('urgent repairs', () => {
  it('reminds at 12 hours and goes to Ops at 24', () => {
    expect(whatIsDue(repair(), after(11.9))).toBeNull();
    expect(whatIsDue(repair(), after(12))).toBe('remind');
    expect(whatIsDue(repair({ reminders: 1 }), after(23.9))).toBeNull();
    expect(whatIsDue(repair({ reminders: 1 }), after(24))).toBe('no_reply');
    expect(replyBy(repair())).toEqual(after(24));
  });

  it('goes to Ops once the day they promised is over, not before', () => {
    const fix = repair({ waitingSince: null, replyDate: endOfLagosDay('2027-03-11') });
    expect(whatIsDue(fix, new Date('2027-03-11T22:59:59Z'))).toBeNull();
    expect(whatIsDue(fix, new Date('2027-03-11T23:00:01Z'))).toBe('date_passed');
    const visit = repair({ waitingSince: null, replyDate: new Date('2027-03-11T09:00:00Z') });
    expect(whatIsDue(visit, new Date('2027-03-11T15:00:00Z'))).toBeNull();
    expect(whatIsDue(visit, new Date('2027-03-11T23:00:01Z'))).toBe('date_passed');
  });

  it('is left alone while Ops has it', () => {
    expect(whatIsDue(repair({ opsSince: after(24) }), after(500))).toBeNull();
  });
});

describe('repairs that are not urgent', () => {
  const calm = (o = {}) => repair({ urgent: false, ...o });

  it('reminds at 3 and 7 days and never goes to Ops', () => {
    expect(whatIsDue(calm(), after(71))).toBeNull();
    expect(whatIsDue(calm(), after(72))).toBe('remind');
    expect(whatIsDue(calm({ reminders: 1 }), after(24 * 6))).toBeNull();
    expect(whatIsDue(calm({ reminders: 1 }), after(24 * 7))).toBe('remind');
    expect(whatIsDue(calm({ reminders: 2 }), after(24 * 90))).toBeNull();
    expect(whatIsDue(calm({ waitingSince: null, replyDate: after(24) }), after(24 * 90))).toBeNull();
    expect(replyBy(calm())).toBeNull();
  });
});

it('closes a fixed repair after 7 days with no answer', () => {
  const fixed = repair({ status: RepairStatus.FIXED, waitingSince: null, fixedAt: start });
  expect(whatIsDue(fixed, after(24 * 7 - 1))).toBeNull();
  expect(whatIsDue(fixed, after(24 * 7))).toBe('close');
});

it('says where a repair stands', () => {
  const stage = (o = {}) => repairStage({ status: RepairStatus.OPEN, replyKind: null, opsReason: null, ...o });
  expect(stage()).toBe('waiting');
  expect(stage({ opsReason: 'no_reply' })).toBe('calling');
  expect(stage({ replyKind: 'fix', opsReason: 'date_passed' })).toBe('calling');
  expect(stage({ replyKind: 'refuse', opsReason: 'refused' })).toBe('refused');
  expect(stage({ replyKind: 'fix' })).toBe('fixing');
  expect(stage({ replyKind: 'visit' })).toBe('visiting');
  expect(stage({ status: RepairStatus.FIXED, replyKind: 'fix' })).toBe('confirm');
});

it('makes a short title from what they wrote', () => {
  expect(repairTitle('no water. Since Monday morning.')).toBe('No water');
  expect(repairTitle('The door is stuck\nand it scrapes')).toBe('The door is stuck');
  const long = repairTitle('There is water coming through the ceiling of the back bedroom whenever it rains');
  expect(long).toBe('There is water coming through the ceiling of the back…');
  expect(repairTitle('...')).toBe('...');
});
