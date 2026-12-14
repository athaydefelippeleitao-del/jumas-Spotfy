import React, { createContext, useContext, useState, useEffect, useRef } from 'react';

interface User {
  id: number;
  username: string;
  email?: string;
  name: string;
  role: 'admin' | 'user';
  city?: string;
  age?: number;
  photoUrl?: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (user: User) => void;
  logout: () => void;
  syncSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_KEY = 'jumas_session';
const OFFLINE_TTL = 7 * 24 * 60 * 60 * 1000;
type Session = { user: User; expiresAt: number } | 'logout' | null;

function readSession(): Session {
  try {
    const stored = localStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    const session = JSON.parse(stored);
    if (session === 'logout') return session;
    return session?.user?.id && session.expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
}

function writeSession(session: Session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Sem espaço para o novo perfil, evite conservar a conta anterior.
    try { localStorage.removeItem(SESSION_KEY); } catch { /* armazenamento bloqueado */ }
  }
}

function cacheUser(user: User, expiresAt = Date.now() + OFFLINE_TTL) {
  const photoUrl = user.photoUrl?.startsWith('data:') ? undefined : user.photoUrl;
  writeSession({ user: { ...user, photoUrl }, expiresAt });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController | null>(null);
  const pendingLogout = useRef(false);

  const syncSession = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const cached = pendingLogout.current ? 'logout' : readSession();
    try {
      if (cached === 'logout') {
        // O cookie HttpOnly só pode ser removido pelo servidor.
        const res = await fetch('/api/auth/logout', { method: 'POST', signal });
        if (!signal.aborted && res.ok) {
          pendingLogout.current = false;
          if (readSession() === 'logout') writeSession(null);
        }
        return;
      }

      const res = await fetch('/api/auth/me', { cache: 'no-store', signal });
      if (signal.aborted) return;
      if (res.status === 401 || res.status === 403) {
        setUser(null);
        writeSession(null);
        return;
      }
      if (!res.ok) throw new Error();
      const { user: current } = await res.json();
      if (signal.aborted) return;
      setUser(current);
      cacheUser(current, cached?.user.id === current.id ? cached.expiresAt : undefined);
    } catch {
      if (!signal.aborted && cached && cached !== 'logout') {
        // Permitir a leitura offline sem reativar controles administrativos.
        setUser({ ...cached.user, role: 'user' });
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem('jumas_cached_user');
    } catch { /* armazenamento bloqueado */ }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_KEY && event.key !== null) return;
      const session = readSession();
      pendingLogout.current = session === 'logout';
      if (session && session !== 'logout') {
        setUser(current => current?.id === session.user.id ? current : null);
        void syncSession();
      } else {
        request.current?.abort();
        setUser(null);
        setLoading(false);
      }
    };

    void syncSession();
    window.addEventListener('online', syncSession);
    window.addEventListener('storage', onStorage);
    return () => {
      request.current?.abort();
      window.removeEventListener('online', syncSession);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // A leitura de uma cifra pode durar vários minutos sem outra chamada à API.
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    const checkActivity = async () => {
      if (pending || document.hidden || !navigator.onLine || pendingLogout.current) return;
      pending = true;
      try {
        const response = await fetch('/api/auth/session', { signal, cache: 'no-store' });
        if (signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          await syncSession();
        } else if (response.ok) {
          const account = await response.json();
          if (!signal.aborted && (account.id !== user.id || account.role !== user.role)) await syncSession();
        }
      } catch {
        // Uma falha de rede transitória não encerra a leitura offline.
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(checkActivity, 60000);
    document.addEventListener('visibilitychange', checkActivity);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkActivity);
    };
  }, [user]);

  const login = (userData: User) => {
    request.current?.abort();
    pendingLogout.current = false;
    cacheUser(userData);
    setUser(userData);
    setLoading(false);
  };

  const logout = () => {
    pendingLogout.current = true;
    setUser(null);
    writeSession('logout');
    void syncSession();
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, syncSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
