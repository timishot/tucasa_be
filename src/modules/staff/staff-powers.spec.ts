import { covers, powersOf, zonesSeen } from './staff-powers';
import { pagesOf } from './staff-pages';

const seat = (role: string, more: object = {}) => ({ role, cityLead: false, headOfOps: false, zoneIds: ['lagos-mainland'], ...more }) as Parameters<typeof powersOf>[0];
const LOWER = {
  Ops: seat('ops'),
  'City lead': seat('ops', { cityLead: true }),
  'Head of ops': seat('ops', { headOfOps: true, zoneIds: [] }),
  Finance: seat('finance', { zoneIds: [] }),
  Support: seat('support'),
  'Read-only': seat('read_only', { zoneIds: [] }),
};

describe('what each staff role can do', () => {
  it.each(Object.entries(LOWER))('%s never gets the Super admin settings or fees', (_, s) => {
    expect(powersOf(s)).not.toContain('settings');
  });

  it('only Finance and Super admins move money', () => {
    const who = Object.entries(LOWER).filter(([, s]) => powersOf(s).includes('money')).map(([n]) => n);
    expect(who).toEqual(['Finance']);
    expect(powersOf(seat('super_admin'))).toContain('money');
  });

  it('only a Head of ops or Super admin manages Ops staff', () => {
    expect(Object.entries(LOWER).filter(([, s]) => powersOf(s).includes('ops_staff')).map(([n]) => n)).toEqual(['Head of ops']);
  });

  it('Read-only can change nothing', () => expect(powersOf(LOWER['Read-only'])).toEqual([]));

  it('Ops and Support stay in their zones; the others see all', () => {
    expect(zonesSeen(LOWER.Ops)).toEqual(['lagos-mainland']);
    expect(covers(LOWER['City lead'], 'lagos-island')).toBe(false);
    expect(covers(LOWER.Support, null)).toBe(false);
    expect(zonesSeen(LOWER['Head of ops'])).toBeNull();
    expect(zonesSeen(LOWER.Finance)).toBeNull();
  });
});
