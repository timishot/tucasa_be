/** The made-up people and homes. Nobody and nowhere here is real. */

const mail = (n) => `${n}@tucasa.test`;
/** Numbers starting 0000 can't be dialled, so no stranger is ever called or texted. */
const phone = (n) => `+23400000000${String(n).padStart(2, '0')}`;

export const people = [
  { n: 1, role: 'landlord', first: 'Folake', last: 'Adebayo', email: mail('folake'), phone: phone(1), bio: 'I look after my own homes in Lagos and answer the same day.' },
  { n: 2, role: 'landlord', first: 'Segun', last: 'Ogunleye', email: mail('segun'), phone: phone(2), bio: 'I live in Akure and show my homes myself.' },
  { n: 3, role: 'landlord', first: 'Bisi', last: 'Oyelaran', email: mail('bisi'), phone: phone(3), bio: 'Homes for students and young workers in Ile-Ife and Ogbomosho.' },
  { n: 4, role: 'agent', first: 'Kunle', last: 'Ajayi', email: mail('kunle'), phone: phone(4), bio: 'Agent for homes in Yaba and Ikeja.', areas: 'Yaba, Ikeja' },
  { n: 5, role: 'tenant', first: 'Amaka', last: 'Nwosu', email: mail('amaka'), phone: phone(5), occupation: 'Nurse', checked: true },
  { n: 6, role: 'tenant', first: 'Dayo', last: 'Balogun', email: mail('dayo'), occupation: 'Student, FUTA', checked: false },
];

const COMMON = ['Prepaid meter', 'Borehole with pump', 'Fenced compound', 'Burglar-proof windows', 'Tiled floors', 'Kitchen cabinets', 'Wardrobes', 'Air conditioning'];

/** `n` matches the picture folder. `agent` homes are looked after by Kunle. */
export const homes = [
  {
    n: 1, owner: 1, agent: true, layout: 'mini', title: 'Bright mini flat, first floor', type: 'mini_flat', beds: 1, baths: 1, size: 49, floor: 'First floor',
    address: '22 Montgomery Road, Yaba, Lagos', lga: 'Lagos Mainland', state: 'Lagos', zone: 'lagos-mainland', lat: 6.5098, lng: 3.3751, rent: 1400000, caution: 100000, power: 15000, visit: 3000,
    fees: [['Service charge', 60000, 'yearly']], nearby: [['UNILAG Main Gate', 15], ['Yaba Market', 8]], features: [...COMMON, 'Inverter', 'Parking'],
    about: 'A bright mini flat on the first floor, with a big living room that has space for a dining table.',
  },
  {
    n: 2, owner: 2, layout: 'studio', title: 'Self-contained near FUTA North Gate', type: 'self_contain', beds: 1, baths: 1, size: 26, floor: 'Ground floor',
    address: '5 Awule Road, Akure', lga: 'Akure South', state: 'Ondo', zone: 'akure', lat: 7.2866, lng: 5.1532, rent: 350000, caution: 30000, power: 6000, visit: 2000,
    fees: [['Waste collection', 6000, 'yearly']], nearby: [['FUTA North Gate', 7]], features: [...COMMON.filter((f) => f !== 'Tiled floors'), 'Space for a generator'],
    about: 'One big room with its own kitchen and bathroom, a short walk from the school gate.',
  },
  {
    n: 3, owner: 2, layout: 'two', title: '2-bed flat with a store', type: 'apartment', beds: 2, baths: 2, size: 82, floor: 'Ground floor',
    address: '11 Oke-Ijebu Road, Akure', lga: 'Akure South', state: 'Ondo', zone: 'akure', lat: 7.2621, lng: 5.2094, rent: 850000, caution: 80000, power: 12000, visit: 3000,
    fees: [['Security', 24000, 'yearly']], nearby: [['Oja Oba Market', 10], ['FUTA South Gate', 18]], features: [...COMMON, 'Gate man at night', 'Parking', 'Laundry space'],
    about: 'A two-bedroom flat with two bathrooms and a store room. The living room runs from the front of the house to the back.',
  },
  {
    n: 4, owner: 1, agent: true, layout: 'three', title: '3-bed flat in Ikeja GRA', type: 'apartment', beds: 3, baths: 2, size: 104, floor: 'Second floor',
    address: '8 Isaac John Street, Ikeja, Lagos', lga: 'Ikeja', state: 'Lagos', zone: 'lagos-mainland', lat: 6.5745, lng: 3.3585, rent: 4500000, caution: 300000, power: 30000, visit: 5000,
    fees: [['Service charge', 250000, 'yearly']], nearby: [['Ikeja City Mall', 12], ['Ikeja station', 9]], features: [...COMMON.filter((f) => f !== 'Tiled floors'), 'Generator', 'CCTV', 'Gate man at night', 'Water heater', 'Parking'],
    about: 'A family flat on the second floor with three bedrooms, two bathrooms and a kitchen big enough to eat in.',
  },
  {
    n: 5, owner: 3, layout: 'studio', title: 'Self-contained close to LAUTECH', type: 'self_contain', beds: 1, baths: 1, size: 26, floor: 'First floor',
    address: '3 Stadium Road, Ogbomosho, Oyo', lga: 'Ogbomosho North', state: 'Oyo', zone: 'ogbomosho', lat: 8.1571, lng: 4.2603, rent: 240000, caution: 20000, power: 6000, visit: 2000,
    fees: [], nearby: [['LAUTECH Main Gate', 9]], features: COMMON.filter((f) => f !== 'Tiled floors'),
    about: 'A quiet self-contained upstairs, with its own kitchen and bathroom.',
  },
  {
    n: 6, owner: 3, layout: 'mini', title: 'Mini flat near OAU', type: 'mini_flat', beds: 1, baths: 1, size: 49, floor: 'Ground floor',
    address: '17 Ede Road, Ile-Ife, Osun', lga: 'Ife Central', state: 'Osun', zone: 'osun', lat: 7.4981, lng: 4.5305, rent: 400000, caution: 40000, power: 10000, visit: 2000,
    fees: [['Waste collection', 8000, 'yearly']], nearby: [['OAU Main Gate', 8]], features: [...COMMON, 'Parking', 'Garden'],
    about: 'A mini flat on the ground floor with a separate bedroom, kitchen and bathroom.',
  },
];

const R = (kind, name, size, features) => ({ kind, name, size, features });
const LIVING = ['Ceiling fan', 'Sofa', 'TV point'], BED = ['Wardrobe', 'Ceiling fan', 'Window', 'Bed'], KITCHEN = ['Cabinets', 'Sink', 'Fridge', 'Cooker'], BATH = ['Shower', 'WC'];
/** Rooms, their sizes in square metres and which of them have a 360° photo, as on the floor plan. */
export const layouts = {
  studio: { rooms: [R('bedroom', 'Main room', 17, BED), R('kitchen', 'Kitchen', 5, KITCHEN), R('bathroom', 'Bathroom', 5, BATH)], tour: ['Main room', 'Kitchen', 'Bathroom'] },
  mini: { rooms: [R('living', 'Living room', 27, LIVING), R('bedroom', 'Bedroom', 10, BED), R('kitchen', 'Kitchen', 6, KITCHEN), R('bathroom', 'Bathroom', 5, BATH)], tour: ['Living room', 'Bedroom', 'Kitchen', 'Bathroom'] },
  two: { rooms: [R('living', 'Living room', 32, LIVING), R('bedroom', 'Main bedroom', 12, BED), R('bedroom', 'Second bedroom', 11, BED), R('kitchen', 'Kitchen', 8, KITCHEN), R('bathroom', 'Main bathroom', 6, BATH), R('bathroom', 'Guest bathroom', 5, BATH), R('other', 'Store', 8, ['Shelves'])], tour: ['Living room', 'Main bedroom', 'Second bedroom', 'Kitchen', 'Main bathroom'] },
  three: { rooms: [R('living', 'Living room', 41, LIVING), R('bedroom', 'Main bedroom', 14, BED), R('bedroom', 'Second bedroom', 12, BED), R('bedroom', 'Third bedroom', 13, BED), R('kitchen', 'Kitchen', 12, KITCHEN), R('bathroom', 'Main bathroom', 7, BATH), R('bathroom', 'Guest bathroom', 6, BATH)], tour: ['Living room', 'Main bedroom', 'Second bedroom', 'Third bedroom', 'Kitchen', 'Main bathroom'] },
};
