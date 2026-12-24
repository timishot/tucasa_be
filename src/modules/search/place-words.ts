// modules/search/place-words.ts: comparing what someone typed with where homes are, forgiving accents, dashes and spelling.

/** "Ilé-Ifẹ̀, Osun" → ["ile", "ife", "osun"], "St Finbarr's" → ["st", "finbarrs"] */
export const wordsOf = (text: string | null | undefined) =>
  (text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2019]+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/**
 * Everything tenants can read about where a home is, as " word word ". The same as wordsOf, in SQL.
 * An index is built on exactly this (HomeSearch migration): change both together, or searches get slow.
 */
export const homeWords = (p = 'p') =>
  `(' ' || regexp_replace(regexp_replace(normalize(lower(COALESCE(${p}."title", '') || ' ' || COALESCE(${p}."address", '') || ' ' || COALESCE(${p}."street", '') || ' ' || COALESCE(${p}."lga", '') || ' ' || COALESCE(${p}."state", '') || ' ' || COALESCE(jsonb_path_query_array(${p}."nearby", '$[*].name')::text, '')), NFD), '[\\u0300-\\u036f''\\u2019]+', '', 'g'), '[^a-z0-9]+', ' ', 'g'))`;

/** Every word typed starts a word of the home's. "ife" finds Ile-Ife, not "wife". */
export const hasWords = (home: string, words: string[]) => words.every((w) => home.includes(` ${w}`));

/** How many letters to change, add, drop or swap to turn one into the other. "akrue" is 1 from "akure". */
export function lettersApart(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Short names are easy to mix up, so they have to be closer. */
const slips = (length: number) => (length < 4 ? 0 : length < 7 ? 1 : 2);

/** Two spellings of one name: "Ogbomoso" and "Ogbomosho". */
export const soundsLike = (a: string, b: string) => {
  const [x, y] = [wordsOf(a).join(''), wordsOf(b).join('')];
  return lettersApart(x, y) <= slips(Math.min(x.length, y.length));
};

/** The one spelled most like it, if any is close enough. */
export function closest<T>(typed: string, all: T[], name: (t: T) => string): T | null {
  const text = wordsOf(typed).join('');
  let best: { at: number; found: T } | null = null;
  for (const found of all) {
    const other = wordsOf(name(found)).join('');
    if (Math.abs(other.length - text.length) > 2) continue;
    const at = lettersApart(text, other);
    if (at <= slips(Math.min(text.length, other.length)) && (!best || at < best.at)) best = { at, found };
  }
  return best?.found ?? null;
}
