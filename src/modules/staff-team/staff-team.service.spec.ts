import { StaffTeamService } from './staff-team.service';

const seat = (more: object) => ({ role: 'ops', zoneIds: ['yaba'], cityLead: false, headOfOps: false, ...more });
const me = { userId: 'me', active: true, ...seat({ role: 'super_admin' }) };

function setUp(them: object) {
  const person = { userId: 'them', active: true, user: { firstName: 'Bola' }, ...seat(them) };
  const update = jest.fn();
  const raise = jest.fn();
  const staff = { person: async () => person, everyone: async () => [me, person], allZones: async () => [{ id: 'yaba', name: 'Yaba' }, { id: 'lekki', name: 'Lekki' }], log: jest.fn() };
  const team = new StaffTeamService({ getRepository: () => ({ update }) } as never, staff as never, { raise } as never, {} as never, {} as never);
  return { update, raise, edit: (to: object, why?: string) => team.edit(me as never, 'them', { ...seat(to), why } as never) };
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
