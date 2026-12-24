// modules/calendar/ics.ts: a calendar feed other calendars can follow, as plain text (RFC 5545).

export interface CalendarEvent {
  id: string;
  title: string;
  /** "2027-01-12" for whole days, or an exact start. */
  day?: string;
  startsAt?: Date;
  minutes?: number;
  place?: string | null;
}

const clean = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const nextDay = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

/** Lines may be 75 bytes long at most; the rest goes on lines that start with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let now = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 74) {
      out.push(now);
      now = ' ';
      size = 1;
    }
    now += ch;
    size += n;
  }
  return [...out, now].join('\r\n');
}

export function calendarFeed(name: string, events: CalendarEvent[], now = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TuCasa//Calendar//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${clean(name)}`];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@tucasa`, `DTSTAMP:${stamp(now)}`);
    if (e.startsAt) {
      lines.push(`DTSTART:${stamp(e.startsAt)}`, `DTEND:${stamp(new Date(e.startsAt.getTime() + (e.minutes ?? 30) * 60_000))}`);
    } else if (e.day) {
      lines.push(`DTSTART;VALUE=DATE:${e.day.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${nextDay(e.day).replace(/-/g, '')}`);
    }
    lines.push(`SUMMARY:${clean(e.title)}`);
    if (e.place) lines.push(`LOCATION:${clean(e.place)}`);
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR', ''].map((l) => (l ? fold(l) : l)).join('\r\n');
}
