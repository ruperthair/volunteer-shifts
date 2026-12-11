import { useState } from 'react';
import { api } from './api.ts';

export function Join({ token, onJoined }: { token: string; onJoined: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Joining is a POST on submit, so link-preview bots that fetch the URL create nothing.
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', '/join', { token, name });
      onJoined();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="narrow stack" onSubmit={submit}>
      <h1>Join the volunteer rota</h1>
      <label>
        Your name, as organisers will see it
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy || !name.trim()}>Join</button>
      <p className="muted">This browser will remember you for 90 days.</p>
    </form>
  );
}
