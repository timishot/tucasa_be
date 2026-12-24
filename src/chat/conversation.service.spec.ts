import { ForbiddenException } from '@nestjs/common';
import { ConversationService } from './conversation.service';

// Ada (tenant) asks about Mr. Adebayo's flat, which Tunde (agent) looks after.
const ADA = 'u-ada';
const ADEBAYO = 'u-adebayo';
const TUNDE = 'u-tunde';
const FLAT = 'p-futa';

function make({ agent = true, paid = false } = {}) {
  const saved: any[] = [];
  const conversations = {
    findOne: jest.fn(async () => null),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => {
      const row = { id: `c-${saved.length + 1}`, ...x };
      saved.push(row);
      return row;
    }),
  };
  const properties = {
    findOne: jest.fn(async () => ({ id: FLAT, landlordId: 'l-1', landlord: { id: 'l-1', userId: ADEBAYO } })),
    exists: jest.fn(async ({ where }) => where.landlord.userId === ADEBAYO),
  };
  const bookings = { exists: jest.fn(async () => paid) };
  const agents = { agentLookingAfter: jest.fn(async () => (agent ? { userId: TUNDE, name: 'Tunde Bakare' } : null)) };
  const svc = new ConversationService(conversations as any, properties as any, bookings as any, { findOneBy: async () => null, upsert: async () => undefined } as any, agents as any, { missing: async () => ({ missing: [] }) } as any, { livesIn: async () => false } as any);
  return { svc, saved };
}

describe('ConversationService: agent answers until the tenant pays', () => {
  it('puts the tenant through to the agent before they pay', async () => {
    const { svc } = make();
    const c = await svc.open(ADA, { participantTwoId: ADEBAYO, propertyId: FLAT } as any);
    expect(c.participantTwoId).toBe(TUNDE);
    expect(c.answeredBy).toEqual({ id: TUNDE, name: 'Tunde Bakare' });
  });

  it("stops the landlord starting that chat", async () => {
    const { svc } = make();
    await expect(svc.open(ADEBAYO, { participantTwoId: ADA, propertyId: FLAT } as any)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('lets tenant and landlord talk once the tenant has paid', async () => {
    const { svc } = make({ paid: true });
    const c = await svc.open(ADA, { participantTwoId: ADEBAYO, propertyId: FLAT } as any);
    expect(c.participantTwoId).toBe(ADEBAYO);
    expect(c.answeredBy).toBeNull();
  });

  it('changes nothing on homes without an agent', async () => {
    const { svc } = make({ agent: false });
    const c = await svc.open(ADA, { participantTwoId: ADEBAYO, propertyId: FLAT } as any);
    expect(c.participantTwoId).toBe(ADEBAYO);
  });

  it('always lets the tenant and the agent talk', async () => {
    const { svc } = make();
    expect(await svc.agentAnswersInstead(FLAT, ADA, TUNDE)).toBeNull();
  });

  it('pauses an old landlord–tenant chat until the tenant pays', async () => {
    const { svc } = make();
    expect(await svc.agentAnswersInstead(FLAT, ADEBAYO, ADA)).toEqual({ userId: TUNDE, name: 'Tunde Bakare' });
  });
});
