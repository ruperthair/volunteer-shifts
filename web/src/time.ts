export { formatLocal, localToUtc, utcToLocal } from '../../api/src/time.ts';
import { formatLocal, utcToLocal } from '../../api/src/time.ts';

const hhmm = (iso: string, zone: string) => formatLocal(iso, zone, { weekday: undefined, day: undefined, month: undefined });

/** "Sat 20 Mar, 09:00–13:00", or with both dates when it crosses midnight. */
export function range(start: string, end: string, zone: string) {
  const sameDay = formatLocal(start, zone, { hour: undefined, minute: undefined }) === formatLocal(end, zone, { hour: undefined, minute: undefined });
  return `${formatLocal(start, zone)}–${sameDay ? hhmm(end, zone) : formatLocal(end, zone)}`;
}
export const times = (start: string, end: string, zone: string) => `${hhmm(start, zone)}–${hhmm(end, zone)}`;

/** Adds minutes to a local "YYYY-MM-DDTHH:mm" time, by the wall clock. */
export const addMinutes = (local: string, minutes: number) =>
  new Date(Date.parse(`${local}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);

export const DEFAULT_START_TIME = '18:00';
export const DEFAULT_LENGTH_MINUTES = 5.5 * 60;

/** A new shift's default start: 18:00 today in the zone, or tomorrow if 18:00 has passed. */
export function defaultStart(now: number, zone: string) {
  const today = utcToLocal(new Date(now).toISOString(), zone);
  const at = `${today.slice(0, 10)}T${DEFAULT_START_TIME}`;
  return at > today ? at : addMinutes(at, 24 * 60);
}
