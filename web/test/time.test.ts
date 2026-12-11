import assert from 'node:assert/strict';
import { test } from 'node:test';
import { range, times } from '../src/time.ts';

test('labels show instance-zone wall time on both sides of a clock change', () => {
  assert.equal(range('2027-03-20T09:00:00.000Z', '2027-03-20T13:00:00.000Z', 'Europe/London'), 'Sat 20 Mar, 09:00–13:00');
  assert.equal(range('2027-04-03T08:00:00.000Z', '2027-04-03T12:00:00.000Z', 'Europe/London'), 'Sat 3 Apr, 09:00–13:00');
  assert.equal(times('2027-04-03T08:00:00.000Z', '2027-04-03T10:00:00.000Z', 'Europe/London'), '09:00–11:00');
});

test('overnight shifts show both dates', () => {
  assert.equal(range('2027-03-20T22:00:00.000Z', '2027-03-21T02:00:00.000Z', 'Europe/London'), 'Sat 20 Mar, 22:00–Sun 21 Mar, 02:00');
});
