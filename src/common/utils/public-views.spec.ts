import { PropertyStatus, type Property } from '@entities/property/property.entity';
import { toClosedHome, toOpenProperty, toPublicProperty, toRunnersHome } from './public-views';

const home = (over: Partial<Property> = {}) =>
  ({
    id: 'home-1',
    status: PropertyStatus.PUBLISHED,
    title: 'Bright mini flat',
    lga: 'Yaba',
    price: 1400000,
    address: '12 Secret Street',
    street: '12 Secret Street',
    zipCode: '100001',
    flat: 'Flat 9',
    latitude: 6.51234,
    longitude: 3.37891,
    ownFeePct: 5,
    ownFeeWhy: 'staff-only note',
    papers: { secret: true },
    aColumnAddedLater: 'new-secret',
    rulesPreferences: { petsAllowed: 'yes', guarantorFormUrl: 'https://files/guarantor', rulesFileUrl: 'https://files/rules', rulesFileName: 'rules.pdf' },
    media: { imageUrls: ['a.jpg', 'b.jpg'], videoUrl: 'tour.mp4', photos360: [{ url: 'x' }], floorPlanUrl: 'plan.png' },
    landlord: { id: 'l-1', userId: 'user-1', type: 'individual', businessName: 'Hidden Ltd', cacNumber: 'RC-1', user: { id: 'user-1', name: 'Folake Adebayo', firstName: 'Folake', email: 'folake@secret.test', phoneNumber: '+2340000000000', banned: false, bio: 'Hello' } },
    ...over,
  }) as unknown as Property;

describe('toOpenProperty', () => {
  it('leaves out the address, account details, files and anything it does not know', () => {
    const text = JSON.stringify(toOpenProperty(home()));
    for (const hidden of ['Secret Street', '100001', 'Flat 9', 'staff-only', 'papers', 'new-secret', 'user-1', 'secret.test', '+234', 'RC-1', 'Hidden Ltd', 'https://files/', 'rules.pdf']) expect(text).not.toContain(hidden);
  });

  it('keeps what the page shows, with the pin rounded', () => {
    expect(toOpenProperty(home())).toMatchObject({ id: 'home-1', title: 'Bright mini flat', lga: 'Yaba', price: 1400000, latitude: 6.51, longitude: 3.38, media: { imageUrls: ['a.jpg', 'b.jpg'], floorPlanUrl: 'plan.png' }, landlord: { about: 'Hello', user: { name: 'Folake Adebayo' } } });
  });

  it('shows only the first photo of a rented home', () => {
    expect(toOpenProperty(home({ status: PropertyStatus.RENTED })).media).toEqual({ imageUrls: ['a.jpg'] });
  });
});

const PRIVATE = ['Flat 9', 'staff-only', 'papers', 'new-secret', 'secret.test', '+234', 'RC-1', 'Hidden Ltd', '6.51234', '3.37891', '0123456789', '1990-01-01'];
const full = () => {
  const h = home({ zoneId: 'yaba', listForMe: { askedAt: 'x', shownBy: 'other', showerPhone: '+2341111111111' }, newPin: { latitude: 6.51234 }, sentBackNote: 'Fix the photos' } as object);
  return { ...h, landlord: { ...h.landlord, payoutAccountNumber: '0123456789', user: { ...h.landlord.user, dateOfBirth: '1990-01-01' } } } as unknown as Property;
};

describe('toPublicProperty', () => {
  it('leaves out everything it does not know, new columns too', () => {
    const text = JSON.stringify(toPublicProperty(full()));
    for (const hidden of [...PRIVATE, 'yaba', 'Fix the photos', 'showerPhone']) expect(text).not.toContain(hidden);
  });

  it('keeps what the site shows people who are logged in', () => {
    expect(toPublicProperty(full())).toMatchObject({ id: 'home-1', address: '12 Secret Street', latitude: 6.51, rulesPreferences: { guarantorFormUrl: 'https://files/guarantor' }, media: { imageUrls: ['a.jpg', 'b.jpg'] }, landlord: { id: 'l-1', user: { firstName: 'Folake' } } });
  });
});

describe('toRunnersHome', () => {
  it("gives an agent the home without the landlord's account, bank details or staff's notes", () => {
    const seen = toRunnersHome(full(), { id: 'agent-1', role: 'agent' });
    for (const hidden of ['staff-only', 'papers', 'secret.test', '+234', 'RC-1', '0123456789', '1990-01-01']) expect(JSON.stringify(seen)).not.toContain(hidden);
    expect(seen).toMatchObject({ flat: 'Flat 9', latitude: 6.51234, sentBackNote: 'Fix the photos', landlord: { id: 'l-1' } });
  });

  it("gives the landlord their own details, without staff's notes", () => {
    const seen = toRunnersHome(full(), { id: 'user-1', role: 'landlord' });
    expect(seen).toMatchObject({ flat: 'Flat 9', listForMe: { shownBy: 'other' }, landlord: { payoutAccountNumber: '0123456789' } });
    for (const hidden of ['staff-only', 'papers']) expect(JSON.stringify(seen)).not.toContain(hidden);
  });

  it('gives staff all of it', () => expect(toRunnersHome(full(), { id: 's', role: 'admin' })).toEqual(full()));
});

it('only names a saved home that has left the site', () => {
  const text = JSON.stringify(toClosedHome(full()));
  for (const hidden of [...PRIVATE, 'Secret Street', 'landlord', 'a.jpg']) expect(text).not.toContain(hidden);
});
