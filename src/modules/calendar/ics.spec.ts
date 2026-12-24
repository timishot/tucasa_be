import { calendarFeed } from './ics';

describe('calendarFeed', () => {
  const now = new Date('2027-01-01T08:00:00Z');

  it('writes a timed inspection and a whole-day move-in', () => {
    const text = calendarFeed('TuCasa', [
      { id: 'v1', title: 'Inspection with Chidi', startsAt: new Date('2027-01-09T10:00:00Z'), minutes: 30, place: 'Akoka, Lagos' },
      { id: 'b1', title: 'Ada moves in', day: '2027-01-31' },
    ], now);
    expect(text).toContain('DTSTART:20270109T100000Z\r\nDTEND:20270109T103000Z');
    expect(text).toContain('LOCATION:Akoka\\, Lagos');
    expect(text).toContain('DTSTART;VALUE=DATE:20270131\r\nDTEND;VALUE=DATE:20270201');
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('keeps every line within 75 bytes and stops a name from adding lines of its own', () => {
    const text = calendarFeed('TuCasa', [{ id: 'x', title: `Ọ̀ṣun\nEND:VEVENT ${'é'.repeat(90)}`, day: '2027-01-01' }], now);
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text.match(/^END:VEVENT/gm)).toHaveLength(1);
  });
});
