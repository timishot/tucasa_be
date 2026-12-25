import { addTry, Count, secondsLeft, TRIES_HERE } from './login-tries';

const at = (minutes: number) => new Date(Date.UTC(2027, 0, 1, 9) + minutes * 60_000);
/** One wrong password at each of these minutes. */
const wrongAt = (...minutes: number[]) => minutes.reduce<Count | undefined>((c, m) => addTry(c, TRIES_HERE, at(m)), undefined)!;

describe('wrong passwords', () => {
  it('waits 15 minutes after the fifth, however slowly they were typed', () => {
    expect(secondsLeft(wrongAt(0, 1, 2, 3), at(3))).toBe(0);
    expect(secondsLeft(wrongAt(0, 1, 2, 3, 4), at(4))).toBe(15 * 60);
    expect(secondsLeft(wrongAt(0, 14, 28, 42, 56), at(56))).toBe(15 * 60);
  });

  it('counts the wait down, never below nothing', () => {
    const count = wrongAt(0, 0, 0, 0, 0);
    expect(secondsLeft(count, at(14))).toBe(60);
    expect(secondsLeft(count, at(15))).toBe(0);
    expect(secondsLeft(count, at(40))).toBe(0);
  });

  it('gives five new tries after the wait', () => {
    expect(wrongAt(0, 0, 0, 0, 0, 15)).toEqual({ tries: 1, startedAt: at(15), waitUntil: null });
  });

  it('starts again an hour after the first', () => {
    expect(wrongAt(0, 1, 2, 59).tries).toBe(4);
    expect(wrongAt(0, 1, 2, 60).tries).toBe(1);
  });

  it('has nothing to wait for before the first', () => {
    expect(secondsLeft(undefined, at(0))).toBe(0);
  });
});
