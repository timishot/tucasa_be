import { PropertyStatus, type Property } from '@entities/property/property.entity';
import { toOpenProperty } from './public-views';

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
