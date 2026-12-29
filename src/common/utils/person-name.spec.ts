import { nameOk } from './person-name';

describe('names', () => {
  it.each(['Ada', "O'Neil", 'J.Adeola', 'Mrs.Ada', 'Ṣọlá Adé-Bello', '', undefined])('takes %s', (n) => expect(nameOk(n)).toBe(true));
  it.each(['<b>Ada</b>', 'go to my-site.example', 'www.site', 'https://x', 'a@b', 'x'.repeat(61), 5])('refuses %s', (n) => expect(nameOk(n)).toBe(false));
});
