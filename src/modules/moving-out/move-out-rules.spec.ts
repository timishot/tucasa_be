import { agentCheckBy, canCheck, checkBy, decideBy, disagreeBy, moveOutStage, reminderDue, replyBy, whatIsDue } from './move-out-rules';

const at = (s: string) => new Date(`${s}+01:00`);
const open = { status: 'open' as const, lastDay: '2027-12-31', agentUserId: null, agentReportedAt: null, reminded: 0, disagreeBy: null };

describe('moving out', () => {
  it('gives three days to check, and the agent two', () => {
    expect(checkBy('2027-12-31')).toEqual(at('2028-01-03T23:59:59.999'));
    expect(agentCheckBy('2027-12-31')).toEqual(at('2028-01-02T23:59:59.999'));
  });

  it('gives 72 hours to disagree, three days to reply and five working days to decide', () => {
    expect(disagreeBy(at('2027-12-31T18:00:00'))).toEqual(at('2028-01-03T18:00:00'));
    expect(replyBy(at('2028-01-02T10:00:00'))).toEqual(at('2028-01-05T23:59:59.999'));
    // Sunday 2 January, so the fifth working day is Friday the 7th.
    expect(decideBy(at('2028-01-02T10:00:00'))).toEqual(at('2028-01-07T23:59:59.999'));
  });

  it('says where a move stands', () => {
    expect(moveOutStage(null, at('2027-12-01T09:00:00'))).toBe('staying');
    expect(moveOutStage(open, at('2027-12-30T23:30:00'))).toBe('notice');
    expect(moveOutStage(open, at('2027-12-31T00:30:00'))).toBe('check_due');
    expect(moveOutStage({ ...open, agentUserId: 'a' }, at('2027-12-01T09:00:00'))).toBe('with_agent');
    expect(moveOutStage({ ...open, agentUserId: 'a', agentReportedAt: new Date() }, new Date())).toBe('agent_found');
    expect(moveOutStage({ ...open, status: 'disputed' }, new Date())).toBe('disputed');
  });

  it('opens the check on the last day, in Nigerian time', () => {
    expect(canCheck(open, at('2027-12-30T23:59:00'))).toBe(false);
    expect(canCheck(open, at('2027-12-31T00:01:00'))).toBe(true);
  });

  it('reminds twice, then gives the money back', () => {
    expect(reminderDue('2027-12-31', at('2027-12-30T12:00:00'))).toBe(0);
    expect(whatIsDue(open, at('2027-12-31T08:00:00'))).toBe('remind');
    expect(whatIsDue({ ...open, reminded: 1 }, at('2028-01-01T08:00:00'))).toBeNull();
    expect(whatIsDue({ ...open, reminded: 1 }, at('2028-01-02T08:00:00'))).toBe('remind');
    expect(whatIsDue({ ...open, reminded: 2 }, at('2028-01-04T00:00:01'))).toBe('no_check');
  });

  it('settles when the tenant says nothing for 72 hours', () => {
    const sent = { ...open, status: 'sent' as const, disagreeBy: at('2028-01-03T18:00:00') };
    expect(whatIsDue(sent, at('2028-01-03T17:59:00'))).toBeNull();
    expect(whatIsDue(sent, at('2028-01-03T18:00:01'))).toBe('no_answer');
    expect(whatIsDue({ ...sent, status: 'disputed' }, at('2028-02-01T00:00:00'))).toBeNull();
  });
});
