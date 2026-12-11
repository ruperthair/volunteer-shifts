import { useState } from 'react';
import { api } from './api.ts';
import { chromeIntent, inAppBrowser, isAndroid } from './inApp.ts';

export function Join({ token, onJoined }: { token: string; onJoined: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const app = inAppBrowser(navigator.userAgent);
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
      <p className={app ? 'warning' : 'muted'}>
        {app
          ? <>You’re in {app}’s built-in browser. It won’t remember you once you leave {app}. Use its menu to choose <strong>Open in browser</strong> before entering your name.</>
          : <>This browser is the one that will remember you. If you opened the link from a chat app, choose <strong>Open in browser</strong> first.</>}
      </p>
      {app && isAndroid(navigator.userAgent) && (
        <a className="button" href={chromeIntent(location.host, token)}>Open in Chrome</a>
      )}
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
