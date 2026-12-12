import { useState, type SubmitEvent } from 'react';
import { ArrowRight, LoaderCircle, Store, UserRound } from 'lucide-react';
import text from '../resources/en.json' with { type: 'json' };
import { message, type Auth } from './session.js';
import { ErrorNotice, Modal, PasswordField } from './Controls.js';

const copy = text.login;
const storageKey = 'infoflex.rememberedUsername';
function rememberedUsername() {
  try { return localStorage.getItem(storageKey) || ''; } catch { return ''; }
}

export function Login({ storeName, auth }: { storeName: string; auth: Auth }) {
  const [saved] = useState(rememberedUsername);
  const [remember, setRemember] = useState(!!saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const username = String(fields.get('username')).trim();
    setBusy(true);
    setError('');
    try {
      await auth.signIn(username, String(fields.get('password')));
      try {
        if (remember) localStorage.setItem(storageKey, username);
        else localStorage.removeItem(storageKey);
      } catch { /* Storage is optional on shared and managed workstations. */ }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className="login-card panel" aria-labelledby="welcome">
    <div className="brand-block">
      <img className="wordmark" src="/infoflex.png" alt={text.logoAlt} width="786" height="342" />
      <div className="store-name"><Store size={16} aria-hidden="true" /><span>{storeName}</span></div>
    </div>
    <h1 id="welcome">{copy.heading}</h1>
    <p className="intro">{copy.subtitle}</p>
    <form className="login-form" onSubmit={submit} method="post">
      {error ? <ErrorNotice>{error}</ErrorNotice> : auth.notice && <p className="notice" role="status">{auth.notice}</p>}
      <div className="field">
        <label htmlFor="username">{copy.username}</label>
        <div className="input-shell">
          <UserRound aria-hidden="true" />
          <input name="username" id="username" defaultValue={saved} placeholder={copy.usernameHint}
            autoComplete="username" autoCapitalize="off" spellCheck={false} required maxLength={100} />
        </div>
      </div>
      <PasswordField label={copy.password} hint={copy.passwordHint} />
      <div className="options">
        <label className="check"><input type="checkbox" checked={remember} onChange={(e) => {
          setRemember(e.target.checked);
          if (!e.target.checked) { try { localStorage.removeItem(storageKey); } catch { /* optional */ } }
        }} />{copy.remember}</label>
        <button type="button" className="link" onClick={() => setHelp(true)}>{copy.help}</button>
      </div>
      <button className="primary sign-in" type="submit" disabled={busy}>
        {busy ? <>{copy.submitting}<LoaderCircle className="spinner" /></> : <>{copy.submit}<ArrowRight /></>}
      </button>
    </form>
    {help && <Modal title={copy.helpTitle} onClose={() => setHelp(false)}>
      <p>{copy.helpText}</p>
      <p>{copy.lockoutText}</p>
      <button className="primary full" onClick={() => setHelp(false)}>{copy.back}</button>
    </Modal>}
  </section>;
}
