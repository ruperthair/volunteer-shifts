import { useState } from 'react';
import { api, type Shift } from './api.ts';
import { localToUtc, utcToLocal } from './time.ts';

interface SubRow { id?: string; name: string; capacity: number; start: string; end: string }

export function ShiftEditor({ shift, zone, onDone }: { shift?: Shift; zone: string; onDone: () => void }) {
  const local = (iso?: string) => (iso ? utcToLocal(iso, zone) : '');
  const [title, setTitle] = useState(shift?.title ?? '');
  const [description, setDescription] = useState(shift?.description ?? '');
  const [start, setStart] = useState(local(shift?.start));
  const [end, setEnd] = useState(local(shift?.end));
  const [capacity, setCapacity] = useState(shift?.capacity ?? 1);
  const [subs, setSubs] = useState<SubRow[]>(
    shift?.subs.map((x) => ({ id: x.id, name: x.name, capacity: x.capacity, start: local(x.start), end: local(x.end) })) ?? [],
  );
  const [error, setError] = useState('');

  const setSub = (i: number, patch: Partial<SubRow>) => setSubs((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const half = subs.find((x) => !x.start !== !x.end);
    if (half) return setError(`Give "${half.name || 'the sub-option'}" both a start and an end time, or neither.`);
    const body = {
      title, description, capacity,
      start: start && localToUtc(start, zone), end: end && localToUtc(end, zone),
      subs: subs.map((x) => ({
        id: x.id, name: x.name, capacity: x.capacity,
        ...(x.start || x.end ? { start: x.start && localToUtc(x.start, zone), end: x.end && localToUtc(x.end, zone) } : {}),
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
        <label>Starts <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label>Ends <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required /></label>
      </div>
      <p className="muted">Times are in {zone}.</p>
      {!subs.length && (
        <label>Places <input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} required /></label>
      )}
      <fieldset className="stack">
        <legend>Sub-options (optional)</legend>
        {subs.length > 0 && <p className="muted">The shift’s places are the sum of these. Leave times empty for the whole shift.</p>}
        {subs.map((x, i) => (
          <div className="row" key={x.id ?? i}>
            <input aria-label="Name" placeholder="Name, e.g. Kitchen" value={x.name} onChange={(e) => setSub(i, { name: e.target.value })} maxLength={60} required />
            <input aria-label="Places" type="number" min={1} max={1000} value={x.capacity} onChange={(e) => setSub(i, { capacity: Number(e.target.value) })} required />
            <input aria-label="From" type="datetime-local" value={x.start} onChange={(e) => setSub(i, { start: e.target.value })} />
            <input aria-label="To" type="datetime-local" value={x.end} onChange={(e) => setSub(i, { end: e.target.value })} />
            <button type="button" onClick={() => setSubs((s) => s.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button type="button" onClick={() => setSubs((s) => [...s, { name: '', capacity: 1, start: '', end: '' }])}>Add sub-option</button>
      </fieldset>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button>{shift ? 'Save' : 'Create shift'}</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
