// modules/search/cities.ts: the cities TuCasa works in, and the ones it's opening next.
export interface City {
  id: string;
  name: string;
  /** Areas or schools people know it by. */
  areas: string;
  open: boolean;
  /** Part of a bigger one on the list: Ile-Ife is in Osun. */
  partOf?: string;
}

export const CITIES: City[] = [
  { id: 'lagos', name: 'Lagos', areas: 'Yaba, Akoka, Surulere, Ikeja, Lekki', open: true },
  { id: 'akure', name: 'Akure', areas: 'FUTA South Gate, Oba-Ile, Alagbaka', open: true },
  { id: 'osun', name: 'Osun', areas: 'Osogbo, and Ile-Ife near OAU', open: true },
  { id: 'osogbo', name: 'Osogbo', areas: 'Near UNIOSUN', open: true, partOf: 'osun' },
  { id: 'ile-ife', name: 'Ile-Ife', areas: 'Near OAU', open: true, partOf: 'osun' },
  { id: 'ogbomosho', name: 'Ogbomosho', areas: 'Under G and near LAUTECH', open: true },
  { id: 'ibadan', name: 'Ibadan', areas: 'Near UI and Bodija', open: false },
  { id: 'abuja', name: 'Abuja', areas: 'Gwarinpa, Wuse, Kubwa', open: false },
];

/** "  ILORIN " and "ilorin" are the same city: "Ilorin". */
export const cityName = (typed: string) =>
  CITIES.find((c) => c.name.toLowerCase() === typed.trim().toLowerCase())?.name ??
  typed
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
