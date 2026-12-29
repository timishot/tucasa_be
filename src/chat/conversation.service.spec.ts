import { ForbiddenException } from '@nestjs/common';
import { ConversationService } from './conversation.service';

// Ada (tenant) asks about Mr. Adebayo's flat, which Tunde (agent) looks after.
const ADA = 'u-ada';
const ADEBAYO = 'u-adebayo';
const TUNDE = 'u-tunde';
const FLAT = 'p-futa';

function make({ agent = true, paid = false, knows = true, status = 'published', missing = [] as string[], started = 0 } = {}) {
  const saved: any[] = [];
  const conversations = {
    findOne: jest.fn(async () => null),
    count: jest.fn(async () => started),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => {
      const row = { id: `c-${saved.length + 1}`, ...x };
      saved.push(row);
      return row;
    }),
  };
  const properties = {
    findOne: jest.fn(async () => ({ id: FLAT, landlordId: 'l-1', status, landlord: { id: 'l-1', userId: ADEBAYO } })),
    exists: jest.fn(async ({ where }) => where.landlord.userId === ADEBAYO),
  };
  const bookings = { exists: jest.fn(async ({ where }) => (where.status ? paid : knows)), manager: { exists: async () => false } };
  const agents = { agentLookingAfter: jest.fn(async () => (agent ? { userId: TUNDE, name: 'Tunde Bakare' } : null)), homesOf: async (id: string) => (agent && id === TUNDE ? [FLAT] : []) };
  const svc = new ConversationService(conversations as any, properties as any, bookings as any, { findOneBy: async () => null, upsert: async () => undefined } as any, agents as any, { missingToAsk: async () => ({ missing }), assertReadyToAsk: async () => { throw new ForbiddenException('CHECKS_NEEDED'); } } as any, { livesIn: async () => false } as any);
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

describe('ConversationService: who may start a chat about a home', () => {
  const BOLA = 'u-bola';
  const start = (svc: ConversationService, from: string, to: string) => svc.open(from, { participantTwoId: to, propertyId: FLAT } as any);

  it('needs one of the two to run the home', async () => {
    const { svc, saved } = make();
    await expect(start(svc, BOLA, ADA)).rejects.toBeInstanceOf(ForbiddenException);
    expect(saved).toHaveLength(0);
  });

  it('lets whoever runs it write only to people who have something to do with it', async () => {
    await expect(start(make({ knows: false }).svc, TUNDE, ADA)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await start(make().svc, TUNDE, ADA)).participantTwoId).toBe(ADA);
  });

  it('lets anyone ask about a live home, but not one that is hidden', async () => {
    expect((await start(make({ knows: false }).svc, ADA, TUNDE)).participantTwoId).toBe(TUNDE);
    await expect(start(make({ knows: false, status: 'inactive' }).svc, ADA, TUNDE)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await start(make({ status: 'rented' }).svc, ADA, TUNDE)).participantTwoId).toBe(TUNDE);
  });

  it('asks for the checks unless the home is theirs', async () => {
    await expect(start(make({ missing: ['id'], agent: false }).svc, BOLA, ADEBAYO)).rejects.toThrow('CHECKS_NEEDED');
    expect((await start(make({ missing: ['id'], agent: false }).svc, ADEBAYO, ADA)).participantTwoId).toBe(ADA);
  });

  it('stops chats with yourself, and too many new ones in a day', async () => {
    await expect(start(make().svc, ADEBAYO, ADEBAYO)).rejects.toThrow('yourself');
    await expect(start(make({ started: 50 }).svc, ADA, TUNDE)).rejects.toThrow('Try again tomorrow');
  });
});
