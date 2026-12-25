import { allAnswered, clashes, feelSafe, together } from './living-rules';

describe('when a tenant and a landlord disagree', () => {
  it('heavy rain: any step worse than promised', () => {
    expect(clashes('rain', 'dry', 'street')).toBe(true);
    expect(clashes('rain', 'dry', 'inside')).toBe(true);
    expect(clashes('rain', 'street', 'street')).toBe(false);
  });

  it('light: one range apart is only counting, two is not', () => {
    expect(clashes('light', '12to18', '6to12')).toBe(false);
    expect(clashes('light', '12to18', 'under6')).toBe(true);
    expect(clashes('light', 'over18', '6to12')).toBe(true);
  });

  it('water: "most days" for "every day" is close enough, never is not', () => {
    expect(clashes('water', 'yes', 'most')).toBe(false);
    expect(clashes('water', 'yes', 'no')).toBe(true);
    expect(clashes('water', 'most', 'no')).toBe(true);
  });

  it('better than promised is fine', () => {
    expect(clashes('rain', 'inside', 'dry')).toBe(false);
    expect(clashes('light', 'under6', 'over18')).toBe(false);
  });

  it('nothing to compare when someone has not answered, or has seen no heavy rain', () => {
    expect(clashes('rain', null, 'inside')).toBe(false);
    expect(clashes('rain', 'dry', null)).toBe(false);
    expect(clashes('rain', 'dry', 'none')).toBe(false);
  });
});

describe('what tenants say together', () => {
  it('says nothing for fewer than three', () => {
    expect(together('water', ['yes', 'yes'])).toBeNull();
    expect(together('rain', ['dry', 'dry', 'none'])).toBeNull();
    expect(feelSafe(['yes', 'no', null])).toBeNull();
  });

  it('light is the middle answer', () => {
    expect(together('light', ['over18', '6to12', '6to12', 'under6'])).toEqual({ answer: '6to12', count: 4, of: 4 });
    expect(together('light', ['over18', '12to18', 'under6'])).toEqual({ answer: '12to18', count: 3, of: 3 });
  });

  it('water is what most said, with how many', () => {
    expect(together('water', ['yes', 'yes', 'no', 'yes'])).toEqual({ answer: 'yes', count: 3, of: 4 });
  });

  it('a tie goes to the worse answer', () => {
    expect(together('rain', ['dry', 'dry', 'street', 'street'])).toEqual({ answer: 'street', count: 2, of: 4 });
  });

  it('leaves out people who have seen no heavy rain', () => {
    expect(together('rain', ['street', 'street', 'dry', 'none'])).toEqual({ answer: 'street', count: 2, of: 3 });
  });

  it('counts who feels safe', () => {
    expect(feelSafe(['yes', 'yes', 'mostly', 'no'])).toEqual({ safe: 2, mostly: 1, of: 4 });
  });
});

it('a landlord has answered once all three are in', () => {
  expect(allAnswered({ light: 'over18', rain: 'dry', water: 'yes' })).toBe(true);
  expect(allAnswered({ light: 'over18', rain: 'dry', water: null })).toBe(false);
  expect(allAnswered(null)).toBe(false);
});
