import { PropertyStatus as P } from '@entities/property/property.entity';
import { newAddressOf } from './home-address';
import { changesToKeep, type HomeLook } from './home-edits';
import { ListingFlowService } from './listing-flow.service';
import { PropertiesService } from './properties.service';

const at = { latitude: 7.25, longitude: 5.19 };
const HOME = { id: 'p-1', landlordId: 'l-1', address: '5 Olu Foam Rd', street: '5 Olu Foam Rd', flat: 'Flat 2', lga: 'Ijapo Estate, Akure', state: 'Ondo', zipCode: null, ...at, price: 100, zoneId: 'z-1', listingType: 'apartment', changesNeedVisit: false };

/** Saves one change as the landlord, or as staff, and gives back the home. */
async function change(row: any, dto: any, { visited = true, staff = false } = {}) {
  const home: any = { ...HOME, verifiedAt: null, filledAt: null, checkedPin: null, newPin: null, newAddress: null, ...row };
  const manager = { exists: async () => visited, query: async () => [] };
  const flow = new ListingFlowService({} as any, {} as any, {} as any, {} as any, {} as any);
  jest.spyOn(flow, 'mustBeOpen').mockResolvedValue({ id: 'z-2' } as any);
  const s = new PropertiesService({ manager, save: async (x: any) => x } as any, {} as any, { priceChanged: async () => undefined } as any, flow, {} as any);
  jest.spyOn(s, 'findById').mockResolvedValue(home);
  return s.update('p-1', dto, staff ? undefined : 'u-1') as Promise<any>;
}

describe('What counts as another address', () => {
  it.each([
    [{ address: '5 Olu Foam Road', street: '5 Olu Foam Road', flat: '2' }],
    [{ address: '5 Olu Foam Road, Ijapo Estate, Akure', lga: 'Akure', state: 'Ondo State' }],
    [{}],
  ])('the same place typed another way is not: %j', (to) => expect(newAddressOf(HOME as any, to as any)).toBeNull());

  it.each([[{ address: '7 Olu Foam Road', street: '7 Olu Foam Road' }], [{ flat: 'Flat 3' }], [{ lga: 'Ondo Town' }], [{ state: 'Lagos' }], [{ street: '9 Oba Road' }]])('a new place is: %j', (to) =>
    expect(newAddressOf(HOME as any, to as any)).toMatchObject(to),
  );
});

describe('A new address', () => {
  const to = { address: '7 Oba Road', street: '7 Oba Road' };

  it.each([P.PUBLISHED, P.RENTED, P.INACTIVE])('waits for staff on a checked home that is %s', async (status) => {
    const saved = await change({ status, verifiedAt: new Date() }, { ...to, price: 200 });
    expect(saved).toMatchObject({ address: '5 Olu Foam Rd', street: '5 Olu Foam Rd', price: 200, changesNeedVisit: false, newAddress: { ...to, lga: HOME.lga, byId: 'u-1' } });
  });

  it('is saved at once when staff change it', async () => {
    expect(await change({ status: P.PUBLISHED, verifiedAt: new Date() }, to, { staff: true })).toMatchObject({ ...to, newAddress: null });
  });

  it('means another visit once we have been there', async () => {
    expect(await change({ status: P.PENDING }, to)).toMatchObject({ ...to, zoneId: 'z-2', changesNeedVisit: true, changesAskedAt: expect.any(Date), newAddress: null });
    expect(await change({ status: P.PENDING }, to, { visited: false })).toMatchObject({ ...to, changesNeedVisit: false });
    expect(await change({ status: P.DRAFT }, to)).toMatchObject({ changesNeedVisit: true });
  });
});

describe('Moving the pin after our visit, before the home is live', () => {
  it('means another visit only when it goes far', async () => {
    expect(await change({ status: P.PENDING }, { latitude: 7.26 })).toMatchObject({ latitude: 7.26, changesNeedVisit: true });
    expect(await change({ status: P.PENDING }, { latitude: 7.251 })).toMatchObject({ latitude: 7.251, changesNeedVisit: false, checkedPin: at });
  });

  it('counts small moves together', async () => {
    const first = await change({ status: P.PENDING }, { latitude: 7.2515 });
    expect(await change(first, { latitude: 7.253 })).toMatchObject({ changesNeedVisit: true });
  });
});

describe('A home we filled in', () => {
  const filled = { status: P.DRAFT, filledAt: new Date() };

  it.each([[{ flat: 'Flat 9' }], [{ latitude: 7.2505 }], [{ listingType: 'duplex' }]])('is marked when its landlord changes %j', async (dto) => expect((await change(filled, dto)).editedAfterFillAt).toBeInstanceOf(Date));

  it('is not marked for a new price, or when staff change it', async () => {
    expect((await change(filled, { price: 300, ...at, address: HOME.address })).editedAfterFillAt).toBeUndefined();
    expect((await change(filled, { flat: 'Flat 9' }, { staff: true })).editedAfterFillAt).toBeUndefined();
  });
});

describe('Photos and rooms', () => {
  const look = (more: Partial<HomeLook> = {}): HomeLook => ({ status: P.PUBLISHED, verifiedAt: new Date(), filledAt: null, newPhotos: null, photos: ['a', 'b'], videos: [], rooms: '1', ...more });

  it('puts new photos of a checked home on the list, also while it is paused', () => {
    expect(changesToKeep(look(), look({ photos: ['b', 'a', 'c'], videos: ['v'] }), 'u-1')).toMatchObject({ newPhotos: { photos: ['c'], videos: ['v'], byId: 'u-1' } });
    expect(changesToKeep(look(), look({ status: P.INACTIVE, photos: ['c'] }), 'u-1')).toMatchObject({ newPhotos: { photos: ['c'] } });
  });

  it('keeps earlier ones until someone looks, or they are taken away', () => {
    const newPhotos = { photos: ['c'], videos: [], at: 'x', byId: 'u-1' };
    expect(changesToKeep(look({ photos: ['a', 'c'] }), look({ photos: ['a', 'c', 'd'], newPhotos }), 'u-1')).toMatchObject({ newPhotos: { photos: ['c', 'd'] } });
    expect(changesToKeep(look({ photos: ['a', 'c'] }), look({ photos: ['a'], newPhotos }), 'u-1')).toEqual({ newPhotos: null });
  });

  it('has nothing to check when photos are only moved around or taken away, or TuCasa has yet to see the home', () => {
    expect(changesToKeep(look(), look({ photos: ['b', 'a'] }), 'u-1')).toBeNull();
    expect(changesToKeep(look(), look({ photos: ['a'] }), 'u-1')).toBeNull();
    expect(changesToKeep(look(), look({ photos: ['c'], status: P.PENDING }), 'u-1')).toBeNull();
    expect(changesToKeep(look(), look({ photos: ['c'], verifiedAt: null }), 'u-1')).toBeNull();
  });

  it.each([P.PENDING, P.DRAFT])('puts photos changed after our visit on the list while the home is %s', (status) => {
    const seen = { status, verifiedAt: null, visited: true };
    expect(changesToKeep(look(seen), look({ ...seen, photos: ['a', 'c'] }), 'u-1')).toMatchObject({ newPhotos: { photos: ['c'] } });
    expect(changesToKeep(look(seen), look({ ...seen, photos: ['a'] }), 'u-1')).toBeNull();
    expect(changesToKeep(look(seen), look({ ...seen, visited: false, photos: ['c'] }), 'u-1')).toBeNull();
  });

  it('marks a home we filled in and visited in both ways', () => {
    const draft = { status: P.DRAFT, verifiedAt: null, filledAt: new Date(), visited: true };
    expect(changesToKeep(look(draft), look({ ...draft, photos: ['c'] }), 'u-1')).toMatchObject({ editedAfterFillAt: expect.any(Date), newPhotos: { photos: ['c'] } });
  });

  it('marks a home we filled in when its photos or rooms change', () => {
    const draft = { status: P.DRAFT, verifiedAt: null, filledAt: new Date() };
    expect(changesToKeep(look(draft), look({ ...draft, rooms: '2' }), 'u-1')).toEqual({ editedAfterFillAt: expect.any(Date) });
    expect(changesToKeep(look(draft), look({ ...draft, photos: ['a'] }), 'u-1')).toEqual({ editedAfterFillAt: expect.any(Date) });
    expect(changesToKeep(look(draft), look(draft), 'u-1')).toBeNull();
  });
});
