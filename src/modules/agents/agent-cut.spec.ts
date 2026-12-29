import { AgentAssignment, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { agentCutAt } from './agent-cut';

// Bisi's agent earned 10% when they said yes to Ada.
const assignment = { id: 'as-1', status: AssignmentStatus.ACTIVE, createdAt: new Date('2026-01-01'), endedAt: null, propertyIds: null, commissionPct: 10 };
const em = (now: any = {}) =>
  ({
    findOne: async (entity: any) => (entity === AgentProfile ? { id: 'a-1' } : { id: 'p-1', landlordId: 'l-1' }),
    find: async (entity: any) => (entity === AgentAssignment ? [{ ...assignment, ...now }] : []),
  }) as any;
const booking = { confirmedBy: 'u-1', confirmedAt: new Date('2026-06-01'), propertyId: 'p-1' };

describe("An agent's share", () => {
  it('is worked out when they say yes', async () => {
    expect(await agentCutAt(em(), booking)).toEqual({ agentId: 'a-1', assignmentId: 'as-1', commissionPct: 10 });
    expect(await agentCutAt(em(), { ...booking, confirmedBy: null as any })).toBeNull();
  });

  it.each([[{ commissionPct: 0 }], [{ propertyIds: ['p-2'] }]])('stays what it was then when the landlord changes %o', async (change) => {
    const agentCut = { agentId: 'a-1', assignmentId: 'as-1', commissionPct: 10 };
    expect(await agentCutAt(em(change), { ...booking, agentCut })).toEqual(agentCut);
  });
});
