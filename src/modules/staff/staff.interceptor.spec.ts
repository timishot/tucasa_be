import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { StaffCan } from './staff-can';
import { StaffInterceptor } from './staff.interceptor';
import { StaffItemsService } from './staff-items.service';

const ID = '0b5e8a52-3c1d-4b7e-9f00-1234567890ab';
class Homes {
  @StaffCan('home_checks', { item: 'home' }) change() {}
  @StaffCan('home_checks', { item: 'area' }) area() {}
  @StaffCan('home_checks', { item: 'home_fee', did: ({ name, part }) => `Removed ${part} from the extra fees of ${name}` }) fee() {}
}

function ask(id: unknown, { zoneIds = ['yaba'], found = true, route = 'change' as 'change' | 'area' | 'fee', headOfOps = false } = {}) {
  const staff = {
    of: async () => ({ role: 'ops', active: true, zoneIds, cityLead: false, headOfOps, needsTwoStep: false }),
    notYourZone: async () => new Error('another zone'),
    log: jest.fn(),
  };
  const ds = { query: async () => (found ? [{ name: 'A home', zones: ['lekki'], ...(route === 'fee' && { homeId: 'home-1', part: 'Parking' }) }] : []) };
  const next = { handle: jest.fn(() => of('done')) };
  const context = {
    getType: () => 'http',
    getHandler: () => Homes.prototype[route],
    getClass: () => Homes,
    switchToHttp: () => ({ getRequest: () => ({ method: 'PUT', user: { role: 'admin' }, params: id === undefined ? {} : { id }, body: {} }) }),
  };
  return { next, staff, result: new StaffInterceptor(new Reflector(), staff as never, new StaffItemsService(ds as never)).intercept(context as never, next as never) };
}

describe("staff and other zones' things", () => {
  it('lets them work in their own zone', async () => {
    const { next, result } = ask(ID, { zoneIds: ['lekki'] });
    await result;
    expect(next.handle).toHaveBeenCalled();
  });

  it('stops them in another zone', async () => {
    const { next, result } = ask(ID);
    await expect(result).rejects.toThrow('another zone');
    expect(next.handle).not.toHaveBeenCalled();
  });

  it.each([ID.replaceAll('-', ''), `{${ID}}`, 'home', '', [ID]])('takes an id written only the usual way, not %j', async (id) => {
    const { next, result } = ask(id);
    await expect(result).rejects.toMatchObject({ status: 400 });
    expect(next.handle).not.toHaveBeenCalled();
  });

  it("stops them when the thing can't be found", async () => {
    await expect(ask(ID, { found: false }).result).rejects.toMatchObject({ status: 404 });
  });

  it('leaves alone new things, areas and staff who cover everywhere', async () => {
    for (const { next, result } of [ask(undefined), ask('lagos-yaba', { route: 'area', found: false }), ask(ID, { found: false, headOfOps: true })]) {
      await result;
      expect(next.handle).toHaveBeenCalled();
    }
  });

  it("writes a change to a home's fees in the home's own History", async () => {
    const { staff, result } = ask(ID, { route: 'fee', headOfOps: true });
    (await result).subscribe();
    expect(staff.log).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ did: 'Removed Parking from the extra fees of A home', itemType: 'home', itemId: 'home-1' }), undefined);
  });
});
