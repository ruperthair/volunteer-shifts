import { useState } from 'react';
import { api, signOutLocal, type Me } from './api.ts';

export function Settings({ me, onChange }: { me: Me; onChange: (m: Me) => void }) {
  const [name, setName] = useState(me.name);
  const [msg, setMsg] = useState('');
  const [confirming, setConfirming] = useState(false);

  const update = async (body: Partial<Me>) => {
    try {
      onChange(await api<Me>('PATCH', '/me', body));
      setMsg('Saved');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const [deleteError, setDeleteError] = useState('');
  const remove = async () => {
    setDeleteError('');
    try {
      await api('DELETE', '/me');
    } catch (e) {
      setDeleteError(`Your data could not be fully deleted: ${(e as Error).message} Please try again.`);
      return;
    }
    signOutLocal();
    location.replace('/');
  };

  return (
    <div className="narrow stack">
      <h1>Settings</h1>
      <form className="row" onSubmit={(e) => { e.preventDefault(); update({ name }); }}>
        <label>Display name <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
        <button disabled={!name.trim() || name.trim() === me.name}>Save</button>
      </form>
      {me.canUseInvites && (
        <label className="check">
          <input type="checkbox" checked={me.invites} onChange={(e) => update({ invites: e.target.checked })} />
          Email me calendar invites for my shifts, with reminders 1 day and 2 hours before
        </label>
      )}
      {msg && <p className="muted">{msg}</p>}
      <section className="danger">
        <h2>Delete my data</h2>
        {!confirming ? (
          <button onClick={() => setConfirming(true)}>Delete my data…</button>
        ) : (
          <>
            <p>This cancels your future sign-ups, removes your name{me.social ? ', email and sign-in account' : ' and this browser’s session'}, and shows your past sign-ups as “Deleted volunteer”. It cannot be undone.</p>
            <div className="row">
              <button className="danger" onClick={remove}>Yes, delete my data</button>
              <button onClick={() => setConfirming(false)}>Keep it</button>
            </div>
            {deleteError && <p className="error">{deleteError}</p>}
          </>
        )}
      </section>
    </div>
  );
}
