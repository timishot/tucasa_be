import { AgentNoticesService } from './agent-notices.service';
import { AgentsService } from './agents.service';

// Tunde's agent had two inspections to show at Tunde's flat, one not paid for yet, and one at a home they still look after.
function make(next: any = null) {
  const property = (id: string) => ({ id, landlordId: 'l-1', landlord: { userId: 'u-tunde', user: { email: 'tunde@example.com', name: 'Tunde' } } });
  const visit = (id: string, status: string, home = 'p-1') => ({ id, status, propertyId: home, hostUserId: 'u-agent', startsAt: new Date(Date.now() + 86_400_000), property: property(home), tenant: { email: 'ada@example.com' } });
  const rows: any[] = [visit('v-1', 'confirmed'), visit('v-2', 'awaiting_payment'), visit('v-3', 'confirmed', 'p-2')];
  const repo = {
    find: async () => rows,
    update: async (where: any, set: any) => rows.filter((v) => where.id.value.includes(v.id) && v.hostUserId === where.hostUserId).forEach((v) => Object.assign(v, set)),
  };
  const mail: any = { sendAgentNotice: jest.fn(async () => undefined) };
  const no = {} as any;
  const svc = new AgentsService({ findOne: async () => ({ id: 'a-1', userId: 'u-agent' }) } as any, no, no, no, no, no, { getRepository: () => repo } as any, new AgentNoticesService(no, no, no, no, no, no, mail), no);
  jest.spyOn(svc, 'agentLookingAfter').mockImplementation(async (id) => (id === 'p-2' ? { userId: 'u-agent' } : next) as any);
  return { rows, mail, move: () => (svc as any).moveVisits({ agentId: 'a-1', landlordId: 'l-1' }) };
}
const to = (mail: any) => mail.sendAgentNotice.mock.calls.map((c: any) => c[0]);

describe("A removed agent's inspections", () => {
  it('go to the landlord, and the tenant is told', async () => {
    const t = make();
    await t.move();
    expect(t.rows.map((v) => v.hostUserId)).toEqual(['u-tunde', 'u-tunde', 'u-agent']);
    // Not for the one nobody has paid for yet.
    expect(to(t.mail)).toEqual(['tunde@example.com', 'ada@example.com']);
  });

  it('go to the new agent when there is one', async () => {
    const t = make({ userId: 'u-new', email: 'new@example.com', name: 'Ngozi' });
    await t.move();
    expect(t.rows.map((v) => v.hostUserId)).toEqual(['u-new', 'u-new', 'u-agent']);
    expect(to(t.mail)[0]).toBe('new@example.com');
  });
});
