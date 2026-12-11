import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMinutes, defaultStart, range, times } from '../src/time.ts';

test('labels show instance-zone wall time on both sides of a clock change', () => {
  assert.equal(range('2027-03-20T09:00:00.000Z', '2027-03-20T13:00:00.000Z', 'Europe/London'), 'Sat 20 Mar, 09:00–13:00');
  assert.equal(range('2027-04-03T08:00:00.000Z', '2027-04-03T12:00:00.000Z', 'Europe/London'), 'Sat 3 Apr, 09:00–13:00');
  assert.equal(times('2027-04-03T08:00:00.000Z', '2027-04-03T10:00:00.000Z', 'Europe/London'), '09:00–11:00');
});

test('overnight shifts show both dates', () => {
  assert.equal(range('2027-03-20T22:00:00.000Z', '2027-03-21T02:00:00.000Z', 'Europe/London'), 'Sat 20 Mar, 22:00–Sun 21 Mar, 02:00');
});

test('a new shift defaults to 18:00 today in the zone, or tomorrow once 18:00 has passed', () => {
  // 16:00 UTC is 17:00 in London in summer: still today.
  assert.equal(defaultStart(Date.parse('2027-07-01T16:00:00Z'), 'Europe/London'), '2027-07-01T18:00');
  // 17:30 UTC is 18:30 in London: tomorrow. In New York it's 13:30: today.
  assert.equal(defaultStart(Date.parse('2027-07-01T17:30:00Z'), 'Europe/London'), '2027-07-02T18:00');
  assert.equal(defaultStart(Date.parse('2027-07-01T17:30:00Z'), 'America/New_York'), '2027-07-01T18:00');
  // Month and year ends roll over.
  assert.equal(defaultStart(Date.parse('2027-12-31T20:00:00Z'), 'Europe/London'), '2028-01-01T18:00');
});

test('the default end is five and a half hours after the start, by the wall clock', () => {
  assert.equal(addMinutes('2027-07-01T18:00', 330), '2027-07-01T23:30');
  assert.equal(addMinutes('2027-07-01T20:00', 330), '2027-07-02T01:30');
});
