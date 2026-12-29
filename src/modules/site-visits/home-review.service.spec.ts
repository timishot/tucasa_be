import { PropertyStatus as P } from '@entities/property/property.entity';
import { HomeReviewService } from './home-review.service';

/** A visited home waiting for a decision. `now` is what the database holds when it's approved. */
function make(now: object) {
  const home = { id: 'p-1', status: P.PENDING, zoneId: 'z-1', landlord: { user: {} }, newPhotos: null };
  const goLive = jest.fn(async () => home);
  const homes = { findOne: async () => home, manager: { transaction: async (work: any) => work({ query: async () => [{ status: P.PENDING, newPhotos: null, ...now }] }) } };
  const s = new HomeReviewService(
    homes as any,
    { find: async () => [{ status: 'done', endedAt: new Date() }] } as any,
    { must: async () => ({ userId: 's-1' }), log: async () => undefined } as any,
    {} as any,
    { landlordChecks: async () => ({ email: true, phone: true, identity: true }), goLive } as any,
    {} as any,
    { live: async () => undefined } as any,
  );
  jest.spyOn(s, 'one').mockResolvedValue({} as any);
  return { s, goLive };
}

describe('Approving a home', () => {
  it('waits while photos changed after the visit are unchecked, even if they changed a moment ago', async () => {
    const { s, goLive } = make({ newPhotos: { photos: ['c'], videos: [], at: 'x', byId: 'u-1' } });
    await expect(s.approve({} as any, 'p-1')).rejects.toMatchObject({ response: { code: 'PHOTOS_CHANGED' } });
    expect(goLive).not.toHaveBeenCalled();
  });

  it('goes ahead once they are checked', async () => {
    const { s, goLive } = make({});
    await s.approve({} as any, 'p-1');
    expect(goLive).toHaveBeenCalled();
  });
});
