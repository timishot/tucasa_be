import { PropertyStatus as P } from '@entities/property/property.entity';
import { FlagStatus } from '@entities/viewing/viewing.entity';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { ListForMeService } from './list-for-me.service';
import { ListingFlowService } from './listing-flow.service';
import { PropertiesService } from './properties.service';

const LANDLORD = 'u-1';

/** One home in a small database that understands plain values, IsNull and Not(IsNull()). */
function make(row: any = {}, flags: FlagStatus[] = []) {
  const home: any = {
    id: 'p-1', landlordId: 'l-1', landlord: { id: 'l-1', userId: LANDLORD, user: {} }, status: P.DRAFT, removedAt: null, verifiedAt: null, listedById: null, turnedDownFor: null,
    changesAsked: null, changesNeedVisit: false, forLandlordSince: null, forIdCheckSince: null, forYesSince: null, filledAt: null, listForMe: null, publishedAt: new Date(), checkedPin: null, editedAfterFillAt: null, ...row,
  };
  const fits = (v: any, want: any) => (want?.type === 'isNull' ? v === null : want?.type === 'not' ? v !== null : v === want);
  const update = jest.fn(async (where: any, set: any) => {
    const hit = typeof where === 'string' || Object.entries(where).every(([k, want]) => fits(home[k], want));
    if (hit) Object.assign(home, set);
    return { affected: hit ? 1 : 0 };
  });
  const repo = { findOne: async () => ({ ...home }), find: async () => [{ ...home }], update, exists: async () => false };
  const m: any = {
    find: async (_: any, { where }: any) => flags.map((status, i) => ({ id: `f-${i}`, propertyId: 'p-1', status })).filter((f) => where.status.value.includes(f.status)),
    findOneOrFail: async () => ({ ...home }),
    update: (_: any, where: any, set: any) => update(where, set),
    query: async () => [],
  };
  const ds: any = { manager: m, getRepository: () => repo, transaction: (work: any) => work(m) };
  const quiet: any = { tell: async () => undefined };
  const flow = new ListingFlowService(ds, { mustHaveAgreedOnce: async () => undefined } as any, {} as any, quiet, {} as any);
  jest.spyOn(flow, 'mustBeOpen').mockResolvedValue({ id: 'z-1' } as any);
  jest.spyOn(flow, 'landlordChecks').mockResolvedValue({ email: true, phone: true, identity: true, identityWaiting: false, agency: false });
  const forMe = new ListForMeService(ds, flow, {} as any, {} as any, quiet, {} as any);
  const me = { id: LANDLORD, role: 'landlord' } as any;
  return { home, flow, forMe, m, publish: () => flow.send('p-1', me) };
}

jest.mock('@/modules/agents/new-home', () => ({ includeNewHome: async () => undefined }));

describe('Homes TuCasa took down', () => {
  it.each([
    [[FlagStatus.UPHELD, FlagStatus.OPEN], FlagStatus.UPHELD],
    [[FlagStatus.UPHELD, FlagStatus.CLEARED], FlagStatus.UPHELD],
    [[FlagStatus.UPHELD, FlagStatus.UNDER_REVIEW], FlagStatus.UNDER_REVIEW],
    [[FlagStatus.OPEN, FlagStatus.CLEARED], undefined],
  ])('%j means %s', async (flags, want) => {
    expect((await takenDownHomes(make({}, flags).m, ['p-1'])).get('p-1')).toBe(want);
  });

  it('stay down whichever way someone tries to put them up', async () => {
    const paused = { status: P.INACTIVE, verifiedAt: new Date(), forLandlordSince: new Date() };
    const a = make(paused, [FlagStatus.UPHELD, FlagStatus.OPEN]);
    await expect(a.publish()).rejects.toThrow('took this home down');
    await expect(a.flow.approve('p-1', LANDLORD)).rejects.toThrow("isn't waiting");
    const b = make({ forYesSince: new Date() }, [FlagStatus.UNDER_REVIEW]);
    await expect(b.forMe.sayYes(b.home, 'site')).rejects.toThrow('took this home down');
    expect([a.home.status, b.home.status]).toEqual([P.INACTIVE, P.DRAFT]);
  });
});

describe('Unpausing a home', () => {
  const paused = { status: P.INACTIVE, verifiedAt: new Date() };

  it('puts one TuCasa already checked straight back', async () => {
    const { home, publish } = make(paused);
    await publish();
    expect(home.status).toBe(P.PUBLISHED);
  });

  it.each([{ turnedDownFor: 'scam' }, { changesAsked: 'New photos' }, { changesNeedVisit: true }])('sends it to TuCasa when %j', async (more) => {
    const { home, publish } = make({ ...paused, ...more });
    await publish();
    expect(home.status).toBe(P.PENDING);
  });

  it('is only for homes that were live: nothing else can be paused', async () => {
    const pause = async (status: P) => {
      const save = jest.fn(async (x) => x);
      const s = new PropertiesService({ save } as any, {} as any, {} as any, {} as any, {} as any);
      jest.spyOn(s, 'findById').mockResolvedValue({ id: 'p-1', status } as any);
      return (await s.archive('p-1')).status;
    };
    expect(await pause(P.PUBLISHED)).toBe(P.INACTIVE);
    await expect(pause(P.PENDING)).rejects.toThrow('Only a live home');
    await expect(pause(P.DRAFT)).rejects.toThrow('Only a live home');
  });
});

describe("A landlord's yes", () => {
  const waiting = { forYesSince: new Date(), filledAt: new Date(), listForMe: {}, filledById: 's-1', latitude: 7.25, longitude: 5.19 };

  it('puts the home live and remembers the pin TuCasa saw', async () => {
    const { home, forMe } = make(waiting);
    await forMe.sayYes(home, 'site');
    expect(home).toMatchObject({ status: P.PUBLISHED, verifiedBy: 's-1', checkedPin: { latitude: 7.25, longitude: 5.19 } });
  });

  it.each([false, true])('goes to staff when they changed the home since (another visit: %s)', async (changesNeedVisit) => {
    const { home, forMe } = make({ ...waiting, editedAfterFillAt: new Date(), changesNeedVisit });
    await forMe.sayYes({ ...home }, 'text');
    expect(home).toMatchObject({ status: P.PENDING, zoneId: 'z-1', yesHow: 'text', forYesSince: null, editedAfterFillAt: null, changesNeedVisit });
  });

  it('stops when the home changes at the same moment', async () => {
    const { home, forMe } = make(waiting);
    const before = { ...home };
    home.editedAfterFillAt = new Date();
    await expect(forMe.sayYes(before, 'site')).rejects.toThrow('already changed');
  });

  it('is over once the home went to TuCasa instead', async () => {
    const { home, forMe, publish } = make(waiting);
    await publish();
    expect(home).toMatchObject({ status: P.PENDING, forYesSince: null, filledAt: null, listForMe: null });
    home.status = P.DRAFT;
    await expect(forMe.sayYes({ ...home }, 'text')).rejects.toThrow("isn't waiting");
  });

  it.each([{ turnedDownFor: 'scam' }, { changesNeedVisit: true }])("doesn't undo TuCasa's decision: %j", async (more) => {
    const { home, forMe } = make({ ...waiting, ...more });
    await expect(forMe.sayYes({ ...home }, 'site')).rejects.toThrow('already changed');
    expect(home.status).toBe(P.DRAFT);
  });
});

describe('Moving the pin of a checked home', () => {
  const at = { latitude: 7.25, longitude: 5.19 };
  const checked = { verifiedAt: new Date(), ...at, checkedPin: at };
  const move = (home: any, to: any) => make().flow.pinToCheck({ ...checked, ...home } as any, to, LANDLORD);

  it('is free for a short way', () => {
    expect(move({}, { latitude: 7.251, longitude: 5.19 })).toBeNull();
    expect(move({ verifiedAt: null }, { latitude: 9, longitude: 9 })).toBeNull();
  });

  it('waits for staff when only one number is sent', () => {
    expect(move({}, { latitude: 7.35 })).toMatchObject({ latitude: 7.35, longitude: 5.19 });
    expect(move({}, { longitude: 5.29 })).toMatchObject({ latitude: 7.25, longitude: 5.29 });
  });

  it('is measured from where TuCasa last saw it, so small moves add up', () => {
    expect(move({ latitude: 7.2515 }, { latitude: 7.253, longitude: 5.19 })).toMatchObject({ meters: expect.any(Number) });
  });
});
