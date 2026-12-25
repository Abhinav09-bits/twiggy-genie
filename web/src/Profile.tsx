import { useState, type FormEvent } from 'react';
import { api, type User } from './api.ts';
import { ProfileFields, readProfile, useOptions } from './ProfileFields.tsx';

export function Profile({ user, onUser, onLogOut }: { user: User; onUser(u: User): void; onLogOut(): void }) {
  const options = useOptions();
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [token, setToken] = useState('');
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try { onUser((await api('/profile', 'PATCH', readProfile(new FormData(e.currentTarget)))).user); setNote({ text: 'Changes saved.' }); }
    catch (err: any) { setNote({ text: err.message, bad: true }); }
  };
  return (
    <main className="page narrow">
      <div className="page-top"><h1>Your profile</h1><button className="quiet" onClick={onLogOut}>Log out</button></div>
      {options && <form className="fields" onSubmit={save}><ProfileFields user={user} options={options} />
        {note && <p className={note.bad ? 'error' : 'notice'} role="status">{note.text}</p>}
        <button className="primary">Save changes</button></form>}
      <section className="connect"><h2>Order from Claude or Cursor</h2>
      <p>Connect another assistant with a private token. It works for 30 days and follows the same food rules. Anyone who has it can order as you, so keep it secret.</p>
      {!token ? <button className="primary" onClick={() => api('/mcp-token', 'POST').then((r) => setToken(r.token), (e) => setNote({ text: e.message, bad: true }))}>Create a token</button> : (
        <><p>Copy it now. It will not be shown again.</p>
          <pre tabIndex={0}>{`Server:  ${location.origin}/mcp\nHeader:  Authorization: Bearer ${token}`}</pre></>)}
      </section>
    </main>
  );
}
