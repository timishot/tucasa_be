import { Filter, typedParts } from './sql';

describe('typedParts', () => {
  it('takes each word on its own, without accents or apostrophes', () => {
    expect(typedParts("  Ngọ́zi  St Finbarr's ")).toEqual([['%ngozi%', '%st%', '%finbarrs%'], null]);
  });

  it('reads a phone number however it is typed', () => {
    for (const typed of ['08031234567', '0803 123 4567', '(0803) 123-4567']) expect(typedParts(typed)[1]).toBe('%8031234567%');
    expect(typedParts('+234 803 123')[1]).toBe('%234803123%');
  });

  it("doesn't take a booking number or a short number for a phone", () => {
    expect(typedParts('TC-48213')).toEqual([['%tc-48213%'], null]);
    expect(typedParts('123')[1]).toBeNull();
  });

  it('takes % and _ as they are', () => {
    expect(typedParts('50%_')[0]).toEqual(['%50\\%\\_%']);
  });
});

describe('Filter.search', () => {
  it('leaves the list alone until something is typed', () => {
    expect(new Filter().search('  ', ['a']).sql).toBe('');
    expect(new Filter().search(undefined, ['a']).sql).toBe('');
  });

  it('keeps its values in step with the other parts', () => {
    const f = new Filter().and('z = ?', 'zone').search('0803', ['a'], 'p').and('b = ?', 2);
    expect(f.args).toEqual(['zone', ['%0803%'], '%803%', 2]);
    expect(f.sql).toMatch(/^WHERE \(z = \$1\) AND .*\$2.*\$3.* AND \(b = \$4\)$/);
  });
});
