import { useState } from 'react';
import { api, type Shift } from './api.ts';
import { addMinutes, DEFAULT_LENGTH_MINUTES, defaultStart, localToUtc, utcToLocal } from './time.ts';

/** `timed`: the sub-option has its own times; otherwise it runs for the whole shift. */
interface SubRow { id?: string; name: string; capacity: number; timed: boolean; start: string; end: string }

export function ShiftEditor({ shift, zone, onDone }: { shift?: Shift; zone: string; onDone: () => void }) {
  const local = (iso?: string) => (iso ? utcToLocal(iso, zone) : '');
  const [title, setTitle] = useState(shift?.title ?? '');
  const [description, setDescription] = useState(shift?.description ?? '');
  const firstStart = shift ? local(shift.start) : defaultStart(Date.now(), zone);
  const [start, setStart] = useState(firstStart);
  const [end, setEnd] = useState(shift ? local(shift.end) : addMinutes(firstStart, DEFAULT_LENGTH_MINUTES));
  // On a new shift the end follows the start until the organiser sets the end themselves.
  const [endFollows, setEndFollows] = useState(!shift);
  const changeStart = (v: string) => {
    setStart(v);
    if (endFollows && v) setEnd(addMinutes(v, DEFAULT_LENGTH_MINUTES));
  };
  const [capacity, setCapacity] = useState(shift?.capacity ?? 1);
  const [subs, setSubs] = useState<SubRow[]>(
    shift?.subs.map((x) => ({ id: x.id, name: x.name, capacity: x.capacity, timed: !!x.start, start: local(x.start), end: local(x.end) })) ?? [],
  );
  const [error, setError] = useState('');

  const setSub = (i: number, patch: Partial<SubRow>) => setSubs((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const half = subs.find((x) => x.timed && (!x.start || !x.end));
    if (half) return setError(`Give "${half.name || 'the sub-option'}" both a start and an end time, or neither.`);
    const body = {
      title, description, capacity,
      start: start && localToUtc(start, zone), end: end && localToUtc(end, zone),
      subs: subs.map((x) => ({
        id: x.id, name: x.name, capacity: x.capacity,
        ...(x.timed ? { start: localToUtc(x.start, zone), end: localToUtc(x.end, zone) } : {}),
      })),
    };
    try {
      await (shift ? api('PUT', `/shifts/${shift.id}`, body) : api('POST', '/shifts', body));
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="stack narrow" onSubmit={save}>
      <h1>{shift ? 'Edit shift' : 'New shift'}</h1>
      <label>Title <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required /></label>
      <label>Description (optional) <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} /></label>
      <div className="row">
        <label>Starts <input type="datetime-local" value={start} onChange={(e) => changeStart(e.target.value)} required /></label>
        <label>Ends <input type="datetime-local" value={end} onChange={(e) => { setEnd(e.target.value); setEndFollows(false); }} required /></label>
      </div>
      <p className="muted">Times are in {zone}.</p>
      {!subs.length && (
        <>
          <label>Places <input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} aria-describedby="places-help" required /></label>
          <p className="muted" id="places-help">
            How many volunteers can sign up. When it’s full, nobody else can sign up. You can’t set it lower than the number already signed up. To split the shift into roles or time slots with their own places, add sub-options below instead.
          </p>
        </>
      )}
      <fieldset className="stack">
        <legend>Sub-options (optional)</legend>
        {subs.length > 0 && (
          <p className="muted">
            For each sub-option: a name and how many volunteers it takes. A sub-option runs for the whole shift unless you tick <em>Own times</em> and give it a start and end inside the shift. The shift’s places are the total of these. Volunteers pick one or more sub-options when they sign up. Only sub-options with their own times can clash: volunteers can’t pick two whose times overlap.
          </p>
        )}
        {subs.map((x, i) => (
          <div className="row" key={x.id ?? i}>
            <input aria-label="Name" placeholder="Name, e.g. Kitchen" value={x.name} onChange={(e) => setSub(i, { name: e.target.value })} maxLength={60} required />
            <input aria-label="Places" type="number" min={1} max={1000} value={x.capacity} onChange={(e) => setSub(i, { capacity: Number(e.target.value) })} required />
            <label className="check">
              <input type="checkbox" checked={x.timed} onChange={(e) => setSub(i, e.target.checked ? { timed: true, start: x.start || start, end: x.end || end } : { timed: false, start: '', end: '' })} />
              Own times
            </label>
            {x.timed && (
              <>
                <input aria-label="From" type="datetime-local" value={x.start} onChange={(e) => setSub(i, { start: e.target.value })} required />
                <input aria-label="To" type="datetime-local" value={x.end} onChange={(e) => setSub(i, { end: e.target.value })} required />
              </>
            )}
            <button type="button" onClick={() => setSubs((s) => s.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button type="button" onClick={() => setSubs((s) => [...s, { name: '', capacity: 1, timed: false, start: '', end: '' }])}>Add sub-option</button>
      </fieldset>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button>{shift ? 'Save' : 'Create shift'}</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
