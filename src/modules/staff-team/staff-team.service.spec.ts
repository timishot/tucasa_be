import { StaffTeamService } from './staff-team.service';

const seat = (more: object) => ({ role: 'ops', zoneIds: ['yaba'], cityLead: false, headOfOps: false, ...more });
const me = { userId: 'me', active: true, ...seat({ role: 'super_admin' }) };

function setUp(them: object, more: object[] = []) {
  const person = { userId: 'them', active: true, user: { firstName: 'Bola' }, ...seat(them) };
  const update = jest.fn();
  const raise = jest.fn();
  const staff = { person: async () => person, everyone: async () => [me, person, ...more], allZones: async () => [{ id: 'yaba', name: 'Yaba' }, { id: 'lekki', name: 'Lekki' }], log: jest.fn() };
  const handlers: Record<string, { approve: (a: object) => Promise<void> }> = {};
  const transaction = jest.fn(async (run: (em: object) => unknown) => run({ update, query: jest.fn() }));
  const approvals = { raise, handle: (kind: string, h: never) => (handlers[kind] = h) };
  const team = new StaffTeamService({ getRepository: () => ({ update }), transaction } as never, staff as never, approvals as never, {} as never, {} as never);
  team.onModuleInit();
  return { update, raise, person, approve: (data: object) => handlers.access.approve({ data }), off: (why?: string) => team.turnOff(me as never, 'them', why), edit: (to: object, why?: string) => team.edit(me as never, 'them', { ...seat(to), why } as never) };
}

describe('changing what a staff member can do', () => {
  it('asks a second Super admin before someone becomes Head of ops', async () => {
    const { edit, raise, update } = setUp({});
    await expect(edit({ headOfOps: true })).rejects.toMatchObject({ status: 400 });
    await expect(edit({ headOfOps: true }, 'Runs every city now')).resolves.toEqual({ state: 'approval' });
    expect(raise.mock.calls[0][1]).toMatchObject({ kind: 'access', title: 'Give Head of ops access to Bola' });
    expect(update).not.toHaveBeenCalled();
  });

  it('still asks for Finance', async () => {
    await expect(setUp({}).edit({ role: 'finance' }, 'Pays refunds')).resolves.toEqual({ state: 'approval' });
  });

  it("doesn't ask to change a zone, or to stop being Head of ops", async () => {
    await expect(setUp({}).edit({ zoneIds: ['lekki'] })).resolves.toEqual({ state: 'saved' });
    await expect(setUp({ headOfOps: true, zoneIds: [] }).edit({})).resolves.toEqual({ state: 'saved' });
  });
});

describe('taking away Super admin', () => {
  const boss = { role: 'super_admin', zoneIds: [] };

  it('waits for a second Super admin before turning one off', async () => {
    const { off, raise, update } = setUp(boss);
    await expect(off()).rejects.toMatchObject({ status: 400 });
    await expect(off('Left the company')).resolves.toEqual({ state: 'approval' });
    expect(raise.mock.calls[0][1]).toMatchObject({ kind: 'access', title: "Turn off Bola's Super admin access", data: { userId: 'them', off: true } });
    expect(update).not.toHaveBeenCalled();
  });

  it('waits too when they move to another role', async () => {
    const { edit, raise, update } = setUp(boss);
    await expect(edit({}, 'Runs Yaba now')).resolves.toEqual({ state: 'approval' });
    expect(raise.mock.calls[0][1].title).toContain('from Super admin to');
    expect(update).not.toHaveBeenCalled();
  });

  it('turns them off once approved', async () => {
    const { approve, update } = setUp(boss);
    await approve({ userId: 'them', off: true });
    expect(update.mock.calls.map((c) => c[2])).toEqual([{ active: false }, expect.objectContaining({ banned: true })]);
  });

  it('never takes away the last one, even once approved', async () => {
    const { approve, update, person } = setUp(boss);
    me.active = false;
    try {
      expect(person.active).toBe(true);
      await expect(approve({ userId: 'them', off: true })).rejects.toMatchObject({ status: 409 });
      expect(update).not.toHaveBeenCalled();
    } finally {
      me.active = true;
    }
  });

  it('still turns off everyone else straight away', async () => {
    const { off, raise } = setUp({});
    await expect(off()).resolves.toEqual({ state: 'off' });
    expect(raise).not.toHaveBeenCalled();
  });
});
