import { useEffect, useState } from 'react';
import { api, type Invite } from './api.ts';
import { formatLocal, localToUtc } from './time.ts';

export function Invites({ zone }: { zone: string }) {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [expiry, setExpiry] = useState('');
  const [fresh, setFresh] = useState<string>();
  const [error, setError] = useState('');
  const load = () => api<Invite[]>('GET', '/invites').then(setInvites, (e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const create = async () => {
    try {
      const inv = await api<Invite>('POST', '/invites', expiry ? { expiresAt: localToUtc(`${expiry}T23:59`, zone) } : {});
      setFresh(`${location.origin}/#/join/${inv.token}`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const revoke = async (id: string) => {
    setError('');
    try { await api('DELETE', `/invites/${id}`); } catch (e) { setError((e as Error).message); }
    load();
  };

  return (
    <div className="stack">
      <h1>Invite links</h1>
      <p className="muted">Anyone with a link can join as a volunteer by entering a name. Links are shown only once, when created. Any organiser can revoke any link.</p>
      <div className="row">
        <label>Expires at the end of (optional) <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
        <button onClick={create}>Create link</button>
      </div>
      {fresh && (
        <p className="card">
          New link: <code>{fresh}</code> <button onClick={() => navigator.clipboard.writeText(fresh)}>Copy</button>
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <table>
        <thead><tr><th>Created</th><th>Created by</th><th>Expires</th><th>Status</th><th /></tr></thead>
        <tbody>
          {invites.map((i) => {
            const expired = i.expiresAt && Date.parse(i.expiresAt) < Date.now();
            return (
              <tr key={i.id}>
                <td>{formatLocal(i.createdAt, zone)}</td>
                <td>{i.createdByName ?? '—'}</td>
                <td>{i.expiresAt ? formatLocal(i.expiresAt, zone, { hour: undefined, minute: undefined }) : 'Never'}</td>
                <td>{i.revoked ? 'Revoked' : expired ? 'Expired' : 'Active'}</td>
                <td>{!i.revoked && !expired && <button onClick={() => revoke(i.id)}>Revoke</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
