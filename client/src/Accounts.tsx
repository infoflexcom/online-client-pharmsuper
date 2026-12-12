import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { Check, KeyRound, Pencil, Plus, Search, UserRound } from 'lucide-react';
import type { StaffAccount } from '../../shared/src/auth.js';
import { roles } from '../../shared/src/contracts.js';
import en from '../../shared/resources/en.json' with { type: 'json' };
import text from '../resources/en.json' with { type: 'json' };
import { ErrorNotice, Modal, PasswordField } from './Controls.js';
import { message, type Auth } from './session.js';

const copy = text.accounts;
type Editor = { mode: 'add'; account?: never } | { mode: 'edit' | 'reset'; account: StaffAccount };

function AccountEditor({ editor, auth, onClose, onSave }: {
  editor: Editor; auth: Auth; onClose: () => void; onSave: (notice: string) => void;
}) {
  const { mode, account } = editor;
  const self = account && account.id === auth.session?.user.id;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title = mode === 'add' ? copy.add : mode === 'edit' ? copy.editTitle : copy.reset;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = data.get('password');
    if (mode !== 'edit' && password !== data.get('confirm')) {
      setError(en.errors.PASSWORD_MISMATCH);
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (mode === 'reset') {
        await auth.request(`users/${account.id}/password`, 'PUT', { password });
        if (self) return auth.clear(text.login.accountChanged);
        onSave(copy.passwordReset);
        return;
      }
      const fields = {
        username: data.get('username'), displayName: data.get('displayName'),
        role: self ? account.role : data.get('role'),
      };
      if (mode === 'add') {
        await auth.request('users', 'POST', { ...fields, password });
        onSave(copy.created);
      } else {
        const { user } = await auth.request<{ user: StaffAccount }>(`users/${account.id}`, 'PATCH', {
          ...fields, isActive: self || data.has('active'),
        });
        if (self) {
          if (account.username !== user.username) return auth.clear(text.login.accountChanged);
          auth.setSession((old) => old && { ...old, user });
        }
        onSave(copy.updated);
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={title} busy={busy} onClose={onClose}>
    <form onSubmit={submit} className="account-form" method="post" autoComplete="off">
      {mode === 'reset' ? <p><strong>{account.displayName} · {account.username}</strong><br />{copy.resetHint}</p> : <>
        <label className="field">{copy.name}
          <input required name="displayName" maxLength={80} defaultValue={account?.displayName} />
        </label>
        <label className="field">{text.login.username}
          <input required name="username" minLength={3} maxLength={40} defaultValue={account?.username}
            autoCapitalize="off" spellCheck={false} />
        </label>
        <label className="field">{copy.role}
          <select name="role" disabled={self} defaultValue={account?.role ?? 'USER'}>
            {roles.map((role) => <option key={role} value={role}>{en.roles[role]}</option>)}
          </select>
        </label>
      </>}
      {mode === 'edit' ? !self && <div>
        <label className="check"><input type="checkbox" name="active" defaultChecked={account.isActive} />{copy.enabled}</label>
        <small>{copy.disableHint}</small>
      </div> : <>
        <PasswordField isNew label={copy.newPassword} hint={copy.passwordHint} />
        <PasswordField isNew name="confirm" label={copy.confirm} />
      </>}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="dialog-actions">
        <button disabled={busy} className="secondary" type="button" onClick={onClose}>{copy.cancel}</button>
        <button disabled={busy} className="primary" type="submit">
          {busy ? copy.saving : mode === 'add' ? copy.create : mode === 'edit' ? copy.save : copy.reset}
        </button>
      </div>
    </form>
  </Modal>;
}

export function Accounts({ auth }: { auth: Auth }) {
  const [users, setUsers] = useState<StaffAccount[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { request } = auth;
  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await request<{ users: StaffAccount[] }>('users');
      setUsers(data.users);
    } catch (err) {
      setError(message(err));
    } finally {
      setLoading(false);
    }
  }, [request]);
  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = users.filter((user) => (!filter || user.role === filter) &&
    `${user.username} ${user.displayName}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="accounts">
    <div className="accounts-heading">
      <div><h1>{copy.heading}</h1><p className="intro">{copy.subtitle}</p></div>
      <button className="primary" onClick={() => setEditor({ mode: 'add' })}><Plus />{copy.add}</button>
    </div>
    <div className="filters">
      <div className="input-shell"><Search aria-hidden="true" />
        <input type="search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <select aria-label={copy.role} value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">{copy.allRoles}</option>
        {roles.map((role) => <option key={role} value={role}>{en.roles[role]}</option>)}
      </select>
    </div>
    {error ? <ErrorNotice>{error} <button className="link" onClick={refresh}>{text.retry}</button></ErrorNotice> :
      notice && <p className="notice success" role="status"><Check size={17} />{notice}</p>}
    {loading || !filtered.length ? <p className="empty">{loading ? copy.loading : copy.empty}</p> :
      <table className="staff-table">
        <thead><tr><th>{copy.staff}</th><th>{copy.role}</th><th>{copy.status}</th><th>{copy.lastLogin}</th><th>{copy.actions}</th></tr></thead>
        <tbody>{filtered.map((user) => {
          const state = !user.isActive ? 'disabled' : user.lockedUntil && user.lockedUntil > Date.now() ? 'locked' : 'active';
          return <tr key={user.id}>
            <td><div className="staff-name"><UserRound size={20} /><div><strong>{user.displayName}</strong><small>{user.username}</small></div></div></td>
            <td>{en.roles[user.role]}</td>
            <td><span className={`status ${state}`}>{copy[state]}</span></td>
            <td>{user.lastLogin ? new Date(user.lastLogin).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : copy.never}</td>
            <td><div className="staff-actions">
              <button className="link" onClick={() => setEditor({ mode: 'edit', account: user })}><Pencil />{copy.edit}</button>
              <button className="link" onClick={() => setEditor({ mode: 'reset', account: user })}><KeyRound />{copy.reset}</button>
            </div></td>
          </tr>;
        })}</tbody>
      </table>}
    {editor && <AccountEditor editor={editor} auth={auth} onClose={() => setEditor(null)} onSave={(confirmation) => {
      setEditor(null);
      setNotice(confirmation);
      void refresh();
    }} />}
  </div>;
}
