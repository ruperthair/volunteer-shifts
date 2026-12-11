export { formatLocal, localToUtc, utcToLocal } from '../../api/src/time.ts';
import { formatLocal } from '../../api/src/time.ts';

const hhmm = (iso: string, zone: string) => formatLocal(iso, zone, { weekday: undefined, day: undefined, month: undefined });

/** "Sat 20 Mar, 09:00–13:00", or with both dates when it crosses midnight. */
export function range(start: string, end: string, zone: string) {
  const sameDay = formatLocal(start, zone, { hour: undefined, minute: undefined }) === formatLocal(end, zone, { hour: undefined, minute: undefined });
  return `${formatLocal(start, zone)}–${sameDay ? hhmm(end, zone) : formatLocal(end, zone)}`;
}
export const times = (start: string, end: string, zone: string) => `${hhmm(start, zone)}–${hhmm(end, zone)}`;
