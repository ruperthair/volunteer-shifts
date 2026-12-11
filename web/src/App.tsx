import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, completeSignIn, hasSocialSession, setConfig, signIn, signOut, type Config, type Me } from './api.ts';
import { Footer } from './Footer.tsx';
import { Invites } from './Invites.tsx';
import { Join } from './Join.tsx';
import { People } from './People.tsx';
import { Settings } from './Settings.tsx';
import { Shifts } from './Shifts.tsx';

const PROVIDERS: Record<string, { idp: string; label: string }> = {
  google: { idp: 'Google', label: 'Sign in with Google' },
  microsoft: { idp: 'Microsoft', label: 'Sign in with Microsoft' },
  apple: { idp: 'SignInWithApple', label: 'Sign in with Apple' },
};

const useHash = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#\/?/, '');
};

export function App() {
  const [config, setCfg] = useState<Config>();
  const [me, setMe] = useState<Me | null>();
  const [error, setError] = useState('');
  const route = useHash();
  useEffect(() => setError(''), [route]); // a message belongs to the page it was shown on

  const loadMe = useCallback(async () => {
    try {
      setMe(await api<Me>('GET', '/me'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const c = await api<Config>('GET', '/config');
        setConfig(c);
        setCfg(c);
        await completeSignIn();
      } catch (e) {
        setError((e as Error).message);
      }
      await loadMe();
    })();
  }, [loadMe]);

  if (!config || me === undefined) return <main>{error ? <p className="error">{error}</p> : <p>Loading…</p>}<Footer /></main>;

  const join = route.match(/^join\/([\w-]+)$/);
  if (join && !me) return <main><Join token={join[1]} onJoined={() => { location.hash = '#/'; loadMe(); }} /><Footer /></main>;

  if (!me)
    return (
      <main className="narrow">
        <h1>Volunteer shifts</h1>
        {error && <p className="error">{error}</p>}
        <div className="stack">
          {config.providers.map((p) => (
            <button key={p} onClick={() => signIn(PROVIDERS[p].idp)}>{PROVIDERS[p].label}</button>
          ))}
        </div>
        <p className="muted">Got an invite link from an organiser? Open it to join without an account.</p>
        <Footer />
      </main>
    );

  const page = route.startsWith('settings') ? 'settings'
    : route.startsWith('invites') && me.isOrganiser ? 'invites'
    : route.startsWith('people') && me.isOrganiser ? 'people'
    : 'shifts';
  return (
    <>
      <header>
        <a href="#/" className="brand">Volunteer shifts</a>
        <nav>
          <a href="#/" aria-current={page === 'shifts'}>Shifts</a>
          {me.isOrganiser && <a href="#/people" aria-current={page === 'people'}>People</a>}
          {me.isOrganiser && <a href="#/invites" aria-current={page === 'invites'}>Invite links</a>}
          <a href="#/settings" aria-current={page === 'settings'}>{me.name}</a>
          {hasSocialSession() && <button className="link" onClick={signOut}>Sign out</button>}
        </nav>
      </header>
      <main>
        {error && <p className="error">{error}</p>}
        {join && (
          <p className="card">
            You’re already signed in as {me.name}, so you don’t need this invite link. <a href="#/">Go to the shifts</a>
          </p>
        )}
        {page === 'shifts' && <Shifts me={me} zone={config.timeZone} />}
        {page === 'invites' && <Invites zone={config.timeZone} />}
        {page === 'people' && <People zone={config.timeZone} />}
        {page === 'settings' && <Settings me={me} onChange={setMe} />}
        <Footer />
      </main>
    </>
  );
}
