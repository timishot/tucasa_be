import { AgentJoiningService } from './agent-joining.service';
import { AgentsService } from './agents.service';

// A landlord invites by email. The answer must not say who, or whether anyone, is behind it.
function make({ working = false, invited = false } = {}) {
  const saved: any[] = [];
  const assignments = {
    exists: jest.fn(async ({ where }: any) => (where.status === 'active' ? working : invited)),
    create: (x: any) => x,
    save: jest.fn(async (x: any) => (saved.push({ id: 'a-1', ...x }), saved[0])),
    findOne: async () => ({ ...saved[0], agent: null, landlord: null }),
  };
  const users = { createQueryBuilder: jest.fn(), findOne: jest.fn() };
  const svc = Object.assign(Object.create(AgentJoiningService.prototype), {
    agents: Object.assign(Object.create(AgentsService.prototype), { assignmentRepo: assignments }),
    assignmentRepo: assignments, userRepo: users,
    landlordRepo: { findOne: async () => ({ id: 'l-1', user: { email: 'Me@example.test' } }) },
    dataSource: { getRepository: () => ({}), query: async () => [{ count: 1 }], manager: {} },
    mail: { sendAgentInviteEmail: jest.fn(async () => undefined) },
  }) as AgentJoiningService;
  return { invite: (email: string) => svc.inviteAgent('u-1', { email, commissionPct: 10 } as never), users, saved };
}

jest.mock('@/common/utils/limits', () => ({ limit: jest.fn(async () => undefined), within: jest.fn(async () => true) }));

describe('inviting an agent by email', () => {
  it('never looks the email up, and gives back only what was typed', async () => {
    const { invite, users, saved } = make();
    const a = await invite('Tunde@Example.test');
    expect(a).toMatchObject({ inviteEmail: 'tunde@example.test', agentId: null, agent: undefined, status: 'pending' });
    expect(saved).toHaveLength(1);
    expect(users.createQueryBuilder).not.toHaveBeenCalled();
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it("refuses the landlord's own email, and one already asked or working", async () => {
    await expect(make().invite('me@example.test')).rejects.toMatchObject({ status: 400 });
    await expect(make({ invited: true }).invite('tunde@example.test')).rejects.toMatchObject({ status: 409 });
    await expect(make({ working: true }).invite('tunde@example.test')).rejects.toMatchObject({ status: 409 });
  });
});
