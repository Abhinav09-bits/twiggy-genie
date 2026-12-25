import { useEffect, useState, type FormEvent } from 'react';
import { api, type User } from './api.ts';
import { Icon, Mark } from './brand.tsx';
import { Hero, REQUESTS } from './Hero.tsx';
import { ProfileFields, readProfile, useOptions } from './ProfileFields.tsx';

type Mode = 'welcome' | 'signup' | 'login';

/** Types out sample requests, once through the list, while the turntable follows. */
function useRequests(active: boolean) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(still ? 99 : 0);
  const [rounds, setRounds] = useState(0);
  const text = REQUESTS[at]!.say;
  const next = () => { setAt((i) => (i + 1) % REQUESTS.length); setShown(still ? 99 : 0); setRounds((r) => r + 1); };
  useEffect(() => {
    if (!active || still) return;
    if (shown < text.length) { const t = setTimeout(() => setShown(shown + 1), 42); return () => clearTimeout(t); }
    if (rounds < REQUESTS.length) { const t = setTimeout(next, 2600); return () => clearTimeout(t); }
  }, [active, still, shown, text, rounds]);
  return { at, typed: text.slice(0, shown), next };
}

export function Auth({ onUser }: { onUser(u: User): void }) {
  const [mode, setMode] = useState<Mode>('welcome');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const options = useOptions();
  const { at, typed, next } = useRequests(mode === 'welcome');
  const go = (m: Mode) => { setError(''); setMode(m); scrollTo(0, 0); };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const login = { email: form.get('email'), password: form.get('password') };
    setBusy(true); setError('');
    try { onUser((await api(`/auth/${mode}`, 'POST', mode === 'signup' ? { ...readProfile(form), ...login } : login)).user); }
    catch (err: any) { setError(err.message); setBusy(false); }
  };
  return (
    <main className="entrance">
      <Hero at={at} />
      <header><button className="logo" onClick={() => go('welcome')} aria-label="Twiggy, back to the start"><Mark size={38} />Twiggy</button>
        {mode === 'welcome' && <button className="quiet" onClick={() => go('login')}>Log in</button>}</header>
      {mode === 'welcome' ? (
        <div className="hello">
          <h1>Say what you want to eat. Genie orders it.</h1>
          <button className="sample" onClick={next} aria-label={`Example: ${REQUESTS[at]!.say}. Show another`}><span>{typed}<i /></span><b><Icon name="send" size={18} /></b></button>
          <p>It checks your allergies, diet and budget, and always asks before it orders.</p>
          <button className="primary big" onClick={() => go('signup')}>Create an account</button>
        </div>
      ) : (
        <form className="sheet" onSubmit={submit} key={mode}>
          <h1>{mode === 'login' ? 'Log in' : 'Create an account'}</h1>
          {mode === 'signup' && options && <ProfileFields options={options} />}
          <label>Email<input name="email" type="email" required autoFocus={mode === 'login'} autoComplete="email" /></label>
          <label>Password<input name="password" type="password" required minLength={mode === 'signup' ? 8 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
            {mode === 'signup' && <small>At least 8 characters</small>}</label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary big" disabled={busy || (mode === 'signup' && !options)}>{mode === 'login' ? 'Log in' : 'Create account'}</button>
          <p className="swap">{mode === 'login' ? 'New here?' : 'Have an account?'} <button type="button" className="link" onClick={() => go(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'Create an account' : 'Log in'}</button></p>
        </form>
      )}
    </main>
  );
}
