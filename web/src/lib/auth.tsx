import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { type SignInResult, type UserDto, api, session } from './api';

interface AuthState {
  user: UserDto | null;
  loading: boolean;
  signedIn(result: SignInResult): void;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!session.get()) {
      setUser(null);
      return;
    }
    try {
      setUser((await api.me()).user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const signedIn = useCallback((result: SignInResult) => {
    session.set(result.token);
    setUser(result.user);
  }, []);

  const signOut = useCallback(async () => {
    await api.logOut().catch(() => undefined);
    session.clear();
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, signedIn, signOut, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
