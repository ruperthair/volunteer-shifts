// Shared with the web app: converts between UTC instants and wall-clock times in the instance zone.

/** Offset of `zone` from UTC at instant `t`, in milliseconds. */
export function zoneOffset(t: number, zone: string): number {
  const name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(t).find((p) => p.type === 'timeZoneName')!.value; // "GMT+01:00" or "GMT"
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000 : 0;
}

/** "2027-03-20T09:00" in `zone` → UTC ISO string. */
export function localToUtc(local: string, zone: string): string {
  const [d, t = '00:00'] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, da, h, mi);
  let utc = wall - zoneOffset(wall, zone);
  utc = wall - zoneOffset(utc, zone); // second pass settles times near a clock change
  return new Date(utc).toISOString();
}

/** UTC ISO string → "2027-03-20T09:00" in `zone`, as a datetime-local input wants it. */
export function utcToLocal(iso: string, zone: string): string {
  const t = Date.parse(iso);
  return new Date(t + zoneOffset(t, zone)).toISOString().slice(0, 16);
}

/** Short human label such as "Sat 20 Mar, 09:00". */
export const formatLocal = (iso: string, zone: string, opts: Intl.DateTimeFormatOptions = {}) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...opts })
    .format(Date.parse(iso));
