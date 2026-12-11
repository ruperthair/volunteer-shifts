import { useEffect, useState } from 'react';
import { api, type Invite, type Person } from './api.ts';
import { formatLocal } from './time.ts';

const day = (iso: string, zone: string) => formatLocal(iso, zone, { hour: undefined, minute: undefined });

export function People({ zone }: { zone: string }) {
  const [people, setPeople] = useState<Person[]>();
  const [invites, setInvites] = useState<Map<string, Invite>>(new Map());
  const [error, setError] = useState('');
  useEffect(() => {
    api<Person[]>('GET', '/volunteers').then(setPeople, (e) => setError(e.message));
    api<Invite[]>('GET', '/invites').then((l) => setInvites(new Map(l.map((i) => [i.id, i]))), () => {});
  }, []);

  const how = (p: Person) => {
    const inv = p.inviteId && invites.get(p.inviteId);
    if (!inv) return p.joinedWith;
    return `Invite link from ${day(inv.createdAt, zone)}${inv.createdByName ? ` (${inv.createdByName})` : ''}${inv.revoked ? ', revoked' : ''}`;
  };

  return (
    <div className="stack">
      <h1>People</h1>
      <p className="muted">Everyone who has signed in or joined with a link. Only organisers can see this page.</p>
      {error && <p className="error">{error}</p>}
      {people?.length === 0 && <p>Nobody yet.</p>}
      {people && people.length > 0 && (
        <table>
          <thead><tr><th>Name</th><th>Joined with</th><th>Joined</th><th>Upcoming sign-ups</th></tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td>{p.name}{p.isOrganiser && <span className="badge">Organiser</span>}</td>
                <td>{how(p)}</td>
                <td>{p.joinedAt ? day(p.joinedAt, zone) : '—'}</td>
                <td>{p.upcoming}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
