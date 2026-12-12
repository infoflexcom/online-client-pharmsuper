import { AlertCircle, Eye, EyeOff, LockKeyhole, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import text from '../resources/en.json' with { type: 'json' };

export function PasswordField({ label, name = 'password', hint, isNew = false }: {
  label: string; name?: string; hint?: string; isNew?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="input-shell">
      <LockKeyhole aria-hidden="true" />
      <input id={id} name={name} autoComplete={isNew ? 'new-password' : 'current-password'}
        type={visible ? 'text' : 'password'} required maxLength={128} minLength={isNew ? 12 : 1} placeholder={hint} />
      <button type="button" className="icon-action" onClick={() => setVisible(!visible)}
        aria-label={visible ? text.login.hidePassword : text.login.showPassword} aria-pressed={visible}>
        {visible ? <EyeOff /> : <Eye />}
      </button>
    </div>
  </div>;
}

export function ErrorNotice({ children }: { children: ReactNode }) {
  return <p role="alert" className="notice error"><AlertCircle aria-hidden="true" size={17} />{children}</p>;
}

export function Modal({ title, children, onClose, busy = false }: {
  title: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={heading} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
    <header className="dialog-title">
      <h2 id={heading}>{title}</h2>
      <button className="icon-action" onClick={onClose} disabled={busy} type="button" aria-label={text.accounts.close}><X /></button>
    </header>
    {children}
  </dialog>;
}
