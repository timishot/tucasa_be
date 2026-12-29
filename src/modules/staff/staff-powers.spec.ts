import { covers, highRole, needsTwoStep, powersOf, zonesSeen } from './staff-powers';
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

describe('roles that need more care', () => {
  const before = process.env.NODE_ENV;
  afterEach(() => { process.env.NODE_ENV = before; });
  const member = (s: object, twoFactorEnabled = false, marked = false) => ({ ...s, needsTwoStep: marked, user: { twoFactorEnabled } }) as never;

  it('are Super admin, Finance and Head of ops', () => {
    expect(Object.entries({ ...LOWER, 'Super admin': seat('super_admin') }).filter(([, s]) => highRole(s)).map(([n]) => n)).toEqual(['Head of ops', 'Finance', 'Super admin']);
  });

  // Undefined too: a server that doesn't say what it is follows the rule.
  it.each(['production', undefined])('need two-step login, however long someone has had one (%s)', (env) => {
    if (env) process.env.NODE_ENV = env;
    else delete process.env.NODE_ENV;
    for (const s of [seat('super_admin'), LOWER.Finance, LOWER['Head of ops']]) {
      expect(needsTwoStep(member(s))).toBe(true);
      expect(needsTwoStep(member(s, true))).toBe(false);
    }
    expect(needsTwoStep(member(LOWER.Ops))).toBe(false);
    expect(needsTwoStep(member(LOWER.Ops, false, true))).toBe(true);
  });
});
