import { closest, hasWords, lettersApart, soundsLike, wordsOf } from './place-words';

describe('wordsOf', () => {
  it('drops accents, dashes and commas', () => expect(wordsOf(' Ilé-Ifẹ̀, Ọ̀ṣun ')).toEqual(['ile', 'ife', 'osun']));
  it('reads a name with or without its apostrophe', () => expect(["St Finbarr's", 'St Finbarr’s', 'st finbarrs'].map((t) => wordsOf(t).join(' '))).toEqual(Array(3).fill('st finbarrs')));
  it('has none for nothing', () => expect([wordsOf(null), wordsOf(' - ')]).toEqual([[], []]));
});

describe('hasWords', () => {
  const home = ' 5 oba road yaba lagos mainland lagos ';
  it('takes words in any order, and the start of one', () => {
    expect(hasWords(home, ['lagos', 'yaba'])).toBe(true);
    expect(hasWords(home, ['yab'])).toBe(true);
  });
  it('needs every word, from its start', () => {
    expect(hasWords(home, ['yaba', 'akure'])).toBe(false);
    expect(hasWords(home, ['aba'])).toBe(false);
  });
});

describe('spelling', () => {
  const cities = ['Akure', 'Yaba', 'Ikeja', 'Lekki', 'Ogbomosho', 'Ile-Ife'];
  const read = (t: string) => closest(t, cities, (c) => c);
  it('counts swapped letters as one slip', () => expect(lettersApart('akrue', 'akure')).toBe(1));
  it('reads common slips', () => expect(['Akrue', 'yabba', 'ogbomoso', 'ile ife', 'leki'].map(read)).toEqual(['Akure', 'Yaba', 'Ogbomosho', 'Ile-Ife', 'Lekki']));
  it("doesn't turn one place into another", () => expect(['ajah', 'ibadan', 'ife', 'oba'].map(read)).toEqual([null, null, null, null]));
  it('knows two spellings of a city', () => expect([soundsLike('Ogbomoso', 'Ogbomosho'), soundsLike('LAUTECH', 'Ogbomosho')]).toEqual([true, false]));
});
