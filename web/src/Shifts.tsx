import { useEffect, useState } from 'react';
import { api, type Me, type Shift, type Signup } from './api.ts';
import { ShiftEditor } from './ShiftEditor.tsx';
import { range, times } from './time.ts';

const places = (n: number) => (n === 1 ? '1 place free' : `${n} places free`);
const free = (n: number) => Math.max(0, n);

export function Shifts({ me, zone }: { me: Me; zone: string }) {
  const [shifts, setShifts] = useState<Shift[]>();
  const [editing, setEditing] = useState<Shift | 'new' | null>(null);
  const [error, setError] = useState('');
  const load = () => api<Shift[]>('GET', '/shifts').then((s) => setShifts(s.sort((a, b) => a.start.localeCompare(b.start))), (e) => setError(e.message));
  useEffect(() => { load(); }, []);

  if (editing) return <ShiftEditor shift={editing === 'new' ? undefined : editing} zone={zone} onDone={() => { setEditing(null); load(); }} />;
  return (
    <div className="stack">
      <div className="row spread">
        <h1>Upcoming shifts</h1>
        {me.isOrganiser && <button onClick={() => setEditing('new')}>New shift</button>}
      </div>
      <p className="muted">Times are in {zone}.</p>
      {error && <p className="error">{error}</p>}
      {shifts?.length === 0 && <p>No upcoming shifts yet.</p>}
      {shifts?.map((s) => <ShiftCard key={s.id} shift={s} me={me} zone={zone} onChange={load} onEdit={() => setEditing(s)} />)}
    </div>
  );
}

function ShiftCard({ shift, me, zone, onChange, onEdit }: { shift: Shift; me: Me; zone: string; onChange: () => void; onEdit: () => void }) {
  const [picks, setPicks] = useState<string[]>(shift.mine?.subs ?? []);
  const mineKey = JSON.stringify(shift.mine?.subs ?? null);
  useEffect(() => setPicks(shift.mine?.subs ?? []), [mineKey]); // after a reload, show what is actually saved
  const [error, setError] = useState('');
  const [showSignups, setShowSignups] = useState(false);
  const started = Date.parse(shift.start) <= Date.now();
  const mine = shift.mine;
  const changed = mine && JSON.stringify([...picks].sort()) !== JSON.stringify([...mine.subs].sort());

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); onChange(); } catch (e) { setError((e as Error).message); }
  };
  const signUp = () => act(() => api('PUT', `/shifts/${shift.id}/signup`, { subs: picks }));
  const cancel = () => act(() => api('DELETE', `/shifts/${shift.id}/signup`));
  const remove = () => confirm(`Delete "${shift.title}"? Its sign-ups are cancelled too.`) && act(() => api('DELETE', `/shifts/${shift.id}`));
  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <article className={`card${mine ? ' mine' : ''}`}>
      <div className="row spread">
        <h2>{shift.title}</h2>
        <span className={free(shift.free) ? 'badge' : 'badge full'}>{free(shift.free) ? places(free(shift.free)) : 'Full'}</span>
      </div>
      <p><strong>{range(shift.start, shift.end, zone)}</strong>{mine && <span className="badge yours">You’re signed up</span>}</p>
      {shift.description && <p className="pre">{shift.description}</p>}
      {shift.subs.length > 0 && (
        <ul className="subs">
          {shift.subs.map((x) => {
            const picked = picks.includes(x.id);
            const wasMine = mine?.subs.includes(x.id);
            return (
              <li key={x.id} className={wasMine ? 'mine' : ''}>
                <label className="check">
                  <input type="checkbox" checked={picked} disabled={started || (!free(x.free) && !wasMine)} onChange={() => toggle(x.id)} />
                  <span>{x.name}</span>
                  <span className="muted">{times(x.start ?? shift.start, x.end ?? shift.end, zone)}</span>
                  <span className="muted">{free(x.free) ? places(free(x.free)) : 'Full'}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="error">{error}</p>}
      {!started && (
        <div className="row">
          {!mine && <button disabled={!free(shift.free) || (shift.subs.length > 0 && !picks.length)} onClick={signUp}>Sign up</button>}
          {mine && shift.subs.length > 0 && <button disabled={!changed || !picks.length} onClick={signUp}>Save my picks</button>}
          {mine && <button onClick={cancel}>Cancel my sign-up</button>}
        </div>
      )}
      {me.isOrganiser && (
        <div className="row organiser">
          <button className="link" onClick={() => setShowSignups((v) => !v)}>{showSignups ? 'Hide' : 'Show'} sign-ups</button>
          <button className="link" onClick={onEdit}>Edit</button>
          <button className="link" onClick={remove}>Delete</button>
        </div>
      )}
      {showSignups && <SignupList shift={shift} onChange={onChange} />}
    </article>
  );
}

function SignupList({ shift, onChange }: { shift: Shift; onChange: () => void }) {
  const [signups, setSignups] = useState<Signup[]>();
  const [error, setError] = useState('');
  const load = () => api<Signup[]>('GET', `/shifts/${shift.id}/signups`).then(setSignups, (e) => setError(e.message));
  useEffect(() => { load(); }, [shift]);
  const remove = async (s: Signup) => {
    if (!confirm(`Remove ${s.name} from "${shift.title}"?`)) return;
    setError('');
    try {
      await api('DELETE', `/shifts/${shift.id}/signups/${s.volunteerId}`);
    } catch (e) {
      setError((e as Error).message);
    }
    load();
    onChange();
  };
  if (error) return <p className="error">{error}</p>;
  if (!signups) return <p className="muted">Loading…</p>;
  if (!signups.length) return <p className="muted">Nobody has signed up yet.</p>;
  const subName = (id: string) => shift.subs.find((x) => x.id === id)?.name ?? '?';
  return (
    <table>
      <tbody>
        {signups.map((s) => (
          <tr key={s.volunteerId}>
            <td>{s.name}</td>
            <td className="muted">{s.subs.map(subName).join(', ')}</td>
            <td><button onClick={() => remove(s)}>Remove</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
