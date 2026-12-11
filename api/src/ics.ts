import { formatLocal } from './time.ts';

export interface Invite {
  method: 'REQUEST' | 'CANCEL';
  uid: string;
  sequence: number;
  start: string; // UTC ISO
  end: string;
  title: string;
  description?: string;
  subs: { name: string; start?: string; end?: string }[];
  timeZone: string;
  organizer: string; // email address that receives calendar replies
  organizerName?: string; // shown by calendar apps instead of the address
  attendee: string;
  stamp: string; // UTC ISO
}

/** RFC 5545 parameter value: quoted, with double quotes and control characters removed (they can't be escaped). */
const quoteParam = (s: string) => `"${s.replace(/["\x00-\x1f]/g, '')}"`;
const utc = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // 20270320T090000Z
// RFC 5545 TEXT: backslash, semicolon and comma get a backslash; newlines become \n.
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets, as RFC 5545 requires. */
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  return [...out, cur].join('\r\n ');
}

const hhmm = (iso: string, zone: string) => formatLocal(iso, zone, { weekday: undefined, day: undefined, month: undefined });

export function describe(inv: Pick<Invite, 'description' | 'subs' | 'timeZone' | 'start' | 'end'>) {
  const parts = inv.description ? [inv.description, ''] : [];
  if (inv.subs.length) {
    parts.push(`Your picks (times in ${inv.timeZone}):`);
    for (const s of inv.subs) parts.push(s.start && s.end ? `- ${s.name} ${hhmm(s.start, inv.timeZone)}–${hhmm(s.end, inv.timeZone)}` : `- ${s.name}`);
  }
  return parts.join('\n');
}

/** One VEVENT spanning the whole shift, with reminders 1 day and 2 hours before. Times are UTC, so no VTIMEZONE is needed. */
export function buildIcs(inv: Invite): string {
  const cancel = inv.method === 'CANCEL';
  const alarm = (trigger: string, text: string) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//volunteer-shifts//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${inv.method}`,
    'BEGIN:VEVENT',
    `UID:${inv.uid}`,
    `SEQUENCE:${inv.sequence}`,
    `DTSTAMP:${utc(inv.stamp)}`,
    `DTSTART:${utc(inv.start)}`,
    `DTEND:${utc(inv.end)}`,
    `SUMMARY:${escape(inv.title)}`,
    `DESCRIPTION:${escape(describe(inv))}`,
    `ORGANIZER${inv.organizerName ? `;CN=${quoteParam(inv.organizerName)}` : ''}:mailto:${inv.organizer}`,
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=${cancel ? 'DECLINED' : 'ACCEPTED'};RSVP=FALSE:mailto:${inv.attendee}`,
    `STATUS:${cancel ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(cancel ? [] : [...alarm('-P1D', `Tomorrow: ${inv.title}`), ...alarm('-PT2H', `In 2 hours: ${inv.title}`)]),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
