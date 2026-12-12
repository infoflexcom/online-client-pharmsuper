import { useCallback, useEffect, useRef, useState } from 'react';
import type { LoginResponse, SessionInfo, StoreIdentity } from '../../shared/src/auth.js';
import en from '../../shared/resources/en.json' with { type: 'json' };
import text from '../resources/en.json' with { type: 'json' };

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : text.networkError;
}

async function send<T>(path: string, method: string, token?: string, body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method, cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = response.status === 204 ? undefined : await response.json();
  if (!response.ok) throw new ApiError(response.status, data?.error?.message ?? en.errors.INTERNAL_ERROR);
  const ttl = Number(response.headers.get('X-Session-TTL-Ms'));
  return { data: data as T, deadline: Date.now() + ttl };
}

export function useStore() {
  const [store, setStore] = useState<StoreIdentity | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const refresh = useCallback(async () => {
    try {
      const { data } = await send<StoreIdentity>('store', 'GET');
      setStore(data);
      setConnection('connected');
    } catch {
      setConnection('offline');
    }
  }, []);
  useEffect(() => {
    void refresh();
    // Public readiness only. A heartbeat must never prolong an idle session.
    const health = window.setInterval(refresh, 30_000);
    return () => clearInterval(health);
  }, [refresh]);
  return { store, connection, refresh };
}

export function useSession() {
  // A reload, window close or sign-out discards the bearer credential. Only an
  // explicitly remembered username is allowed in persistent browser storage.
  const token = useRef<string | undefined>(undefined);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [notice, setNotice] = useState('');

  const clear = useCallback((reason: string) => {
    token.current = undefined;
    setDeadline(0);
    setSession(null);
    setNotice(reason);
  }, []);

  useEffect(() => {
    if (!deadline) return;
    const expire = () => {
      if (Date.now() >= deadline) clear(en.errors.SESSION_EXPIRED);
    };
    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()) + 1);
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [deadline, clear]);

  async function signIn(username: string, password: string) {
    const result = await send<LoginResponse>('auth/login', 'POST', undefined, { username, password });
    const { token: key, ...account } = result.data;
    token.current = key;
    setDeadline(result.deadline);
    setSession(account);
    setNotice('');
  }

  function signOut() {
    const key = token.current;
    clear(text.login.signedOut);
    if (key) void send('auth/logout', 'POST', key).catch(() => { /* local access is already cleared */ });
  }

  const request = useCallback(async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const key = token.current;
    if (!key) throw new ApiError(401, en.errors.SIGN_IN_REQUIRED);
    try {
      const result = await send<T>(path, method, key, body);
      if (key === token.current) setDeadline(result.deadline);
      return result.data;
    } catch (error) {
      if (key === token.current && error instanceof ApiError && error.status === 401) clear(error.message);
      throw error;
    }
  }, [clear]);

  const download = useCallback(async (path: string, fileName: string) => {
    const key = token.current;
    if (!key) throw new ApiError(401, en.errors.SIGN_IN_REQUIRED);
    const response = await fetch(`/api/${path}`, { cache: 'no-store', credentials: 'omit', redirect: 'error', headers: { Authorization: `Bearer ${key}` } });
    if (!response.ok) { const data = await response.json().catch(() => undefined); throw new ApiError(response.status, data?.error?.message ?? en.errors.INTERNAL_ERROR); }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = fileName; anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  return { session, notice, signIn, signOut, clear, request, download, setSession };
}

export type Auth = ReturnType<typeof useSession>;
