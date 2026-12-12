import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Clock3, LogOut, Monitor, Store } from 'lucide-react';
import en from '../../shared/resources/en.json' with { type: 'json' };
import text from '../resources/en.json' with { type: 'json' };
import { useSession, useStore } from './session.js';
import { Login } from './Login.js';
import { Accounts } from './Accounts.js';
import { Workbench } from './Workbench.js';
import { Backdrop } from './Backdrop.js';
import './styles.css';

declare const __VERSION__: string;

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="clock">
      <Clock3 aria-hidden="true" />
      <time dateTime={now.toISOString()}>
        {now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
      </time>
      <span>
        {now.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}
      </span>
    </div>
  );
}

function App() {
  const { connection, store, refresh } = useStore();
  const auth = useSession();
  const { session } = auth;
  const [adminView, setAdminView] = useState<'accounts' | 'operations'>('accounts');
  const [backupInfo, setBackupInfo] = useState('');
  const [licence, setLicence] = useState<{ visible: boolean; message?: string; daysLeft?: number | null; expiryDate?: string | null; colour?: string | null; status?: string } | null>(null);
  const [licencePopup, setLicencePopup] = useState(false);
  const popupUser = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!session) { setLicence(null); setLicencePopup(false); popupUser.current = null; return; }
      try { const value = await auth.request<typeof licence>('licence/status'); if (active) { setLicence(value); if (session.user.role === 'ADMIN' && popupUser.current !== session.user.id && value?.visible) { popupUser.current = session.user.id; setLicencePopup(true); } } }
      catch { if (active) setLicence(null); }
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => { active = false; clearInterval(timer); };
  }, [session, auth.request]);
  const storeName = store?.storeName ?? en.defaultStoreName;
  const canManage = session?.permissions.includes('users.manage');
  return (
    <div className="app-shell">
      <Backdrop />
      <header className="app-header">
        <div className="app-brand">
          <div className="app-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <span>{text.appName}</span>
          {store && <span className="edition">{text.edition[store.edition]}</span>}
        </div>
        <div role="status" className={`connection ${connection}`}>
          <i aria-hidden="true" />
          {text[connection]}
          {connection === 'offline' && (
            <button className="link" onClick={refresh}>
              {text.retry}
            </button>
          )}
        </div>
      </header>
      {licence?.visible && <aside className={`licence-banner ${licence.colour ?? 'red'}`} role="status">{licence.message}{session?.user.role === 'ADMIN' && <button className="link" onClick={() => window.alert('Licence activation is not configured yet.')}>Renew / Activate</button>}</aside>}
      {licence?.status === 'EXPIRED' && <section className="licence-expired" role="alert"><h1>Update required</h1><p>{session?.user.role === 'ADMIN' ? 'Contact your vendor to renew this licence.' : 'Licence expired. Contact the Admin.'}</p></section>}
      {licencePopup && licence && <div className="licence-dialog-backdrop"><section className="licence-dialog" role="dialog" aria-modal="true" aria-labelledby="licence-dialog-title"><h2 id="licence-dialog-title">Licence reminder</h2><p>{licence.message}</p><p>Expiry date: {licence.expiryDate}</p><div><button className="primary" onClick={() => window.alert('Online and offline activation are not configured yet.')}>Renew now</button><button className="secondary" onClick={() => setLicencePopup(false)}>Remind me later</button></div></section></div>}
      <main>
        {!session ? (
          <Login storeName={storeName} auth={auth} />
        ) : (
          <section className={`panel signed-in ${canManage ? 'admin' : 'staff'}`}>
            <header className="account-header">
              <div className="account-id">
                <Store aria-hidden="true" />
                <div>
                  <strong>{storeName}</strong>
                  <small>
                    {session.user.displayName} · {en.roles[session.user.role]}
                  </small>
                </div>
              </div>
              <button className="secondary" onClick={auth.signOut}>
                <LogOut />
                {text.login.signOut}
              </button>
            </header>
            {canManage ? (
              <>
                <div className="backup-tools"><button className="secondary" onClick={async () => { try { const result = await auth.request<{fileName:string;createdAt:string}>('maintenance/backup','POST'); setBackupInfo(`Backup created: ${result.fileName}`); await auth.download(`maintenance/backup/${encodeURIComponent(result.fileName)}`, result.fileName); } catch { setBackupInfo('Backup failed. Check server storage and permissions.'); } }}>{backupInfo || 'Create database backup'}</button></div>
                <nav className="work-tabs admin-tabs" aria-label={text.workbench.ariaAdmin}>
                  <button
                    className={adminView === 'accounts' ? 'selected' : ''}
                    onClick={() => setAdminView('accounts')}
                  >
                    Staff accounts
                  </button>
                  <button
                    className={adminView === 'operations' ? 'selected' : ''}
                    onClick={() => setAdminView('operations')}
                  >
                    POS and inventory
                  </button>
                </nav>
                {adminView === 'accounts' ? <Accounts auth={auth} /> : <Workbench auth={auth} />}
              </>
            ) : (
              <Workbench auth={auth} />
            )}
          </section>
        )}
      </main>
      <footer className="app-footer">
        <div className="version">
          <Monitor aria-hidden="true" />
          {text.desktop}
          <i />
          {text.version} {__VERSION__}
        </div>
        <Clock />
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
