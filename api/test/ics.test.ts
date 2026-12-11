import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { buildIcs, describe, type Invite } from '../src/ics.ts';

const base: Invite = {
  method: 'REQUEST', uid: 'u-1@volunteer-shifts', sequence: 0,
  start: '2027-03-20T09:00:00.000Z', end: '2027-03-20T13:00:00.000Z',
  title: 'Saturday market', description: 'Bring gloves; it gets cold, honestly.',
  subs: [
    { name: 'Kitchen', start: '2027-03-20T09:00:00.000Z', end: '2027-03-20T11:00:00.000Z' },
    { name: 'Front desk', start: '2027-03-20T11:00:00.000Z', end: '2027-03-20T13:00:00.000Z' },
  ],
  timeZone: 'Europe/London', organizer: 'shifts@example.org', attendee: 'sam@example.com', stamp: '2027-03-01T12:00:00.000Z',
};
const event = (ics: string) => new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent')!;

test('request: whole shift, both alarms, picks with times in the description', (t) => {
  const ics = buildIcs(base);
  t.assert.snapshot(ics);
  const ev = event(ics);
  assert.equal(ev.getFirstPropertyValue('uid'), 'u-1@volunteer-shifts');
  assert.equal(ev.getFirstPropertyValue('sequence'), 0);
  assert.equal(ev.getFirstPropertyValue('dtstart')!.toString(), '2027-03-20T09:00:00Z');
  assert.equal(ev.getFirstPropertyValue('dtend')!.toString(), '2027-03-20T13:00:00Z');
  assert.deepEqual(ev.getAllSubcomponents('valarm').map((a) => a.getFirstPropertyValue('trigger')!.toString()), ['-P1D', '-PT2H']);
  assert.equal(ev.getFirstPropertyValue('description'),
    'Bring gloves; it gets cold, honestly.\n\nYour picks (times in Europe/London):\n- Kitchen 09:00–11:00\n- Front desk 11:00–13:00');
});

test('update: same UID, higher SEQUENCE', (t) => {
  const ics = buildIcs({ ...base, sequence: 3, start: '2027-03-20T10:00:00.000Z', subs: [base.subs[1]] });
  t.assert.snapshot(ics);
  const ev = event(ics);
  assert.equal(ev.getFirstPropertyValue('uid'), 'u-1@volunteer-shifts');
  assert.equal(ev.getFirstPropertyValue('sequence'), 3);
  assert.doesNotMatch(String(ev.getFirstPropertyValue('description')), /Kitchen/);
});

test('cancel: METHOD:CANCEL with the same UID and no alarms', (t) => {
  const ics = buildIcs({ ...base, method: 'CANCEL', sequence: 4 });
  t.assert.snapshot(ics);
  const cal = new ICAL.Component(ICAL.parse(ics));
  assert.equal(cal.getFirstPropertyValue('method'), 'CANCEL');
  assert.equal(event(ics).getFirstPropertyValue('uid'), 'u-1@volunteer-shifts');
  assert.equal(event(ics).getFirstPropertyValue('status'), 'CANCELLED');
  assert.equal(event(ics).getAllSubcomponents('valarm').length, 0);
});

test('long lines are folded at 75 octets and still parse', () => {
  const ics = buildIcs({ ...base, description: 'é'.repeat(200) });
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.ok(String(event(ics).getFirstPropertyValue('description')).startsWith('é'.repeat(200)));
});

test('across a clock change the invite still says 09:00 local', () => {
  const after = { ...base, start: '2027-04-03T08:00:00.000Z', end: '2027-04-03T12:00:00.000Z', subs: [{ name: 'Kitchen', start: '2027-04-03T08:00:00.000Z', end: '2027-04-03T10:00:00.000Z' }] };
  const ev = event(buildIcs(after));
  assert.equal(ev.getFirstPropertyValue('dtstart')!.toString(), '2027-04-03T08:00:00Z');
  assert.match(String(ev.getFirstPropertyValue('description')), /Kitchen 09:00–11:00/);
});

test('backslashes are escaped before anything else', () => {
  const ev = event(buildIcs({ ...base, title: 'Path C:\\new\\table; ok, fine' }));
  assert.equal(ev.getFirstPropertyValue('summary'), 'Path C:\\new\\table; ok, fine');
  assert.match(buildIcs({ ...base, title: 'a\\b' }), /SUMMARY:a\\\\b\r\n/);
});

test('a pick without its own times is listed by name only', () => {
  const text = describe({ ...base, subs: [{ name: 'Kitchen' }, base.subs[1]] });
  assert.match(text, /\n- Kitchen\n- Front desk 11:00–13:00$/);
});

test('the organiser can have a display name, quoted safely', () => {
  const ics = buildIcs({ ...base, organizer: 'no-reply@shifts.example.org', organizerName: 'Example "Food" Bank; shifts' });
  assert.match(ics, /\r\nORGANIZER;CN="Example Food Bank; shifts":mailto:no-reply@shifts\.example\.org\r\n/);
  const org = event(ics).getFirstProperty('organizer')!;
  assert.deepEqual([org.getParameter('cn'), org.getFirstValue()], ['Example Food Bank; shifts', 'mailto:no-reply@shifts.example.org']);
});
