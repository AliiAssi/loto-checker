import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { type SignInResult, type UserDto, api, session } from './api';
import { forgetGoogleAccount } from './google';
import { registerForPush } from './push';

interface AuthState {
  user: UserDto | null;
  loading: boolean;
  /** There is a saved session, but the last check couldn't reach the server. */
  offline: boolean;
  signedIn(result: SignInResult): Promise<void>;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/** The signed-in user, null when signed out, or 'offline' (keep the saved session; screens say there's no internet). */
async function loadUser(): Promise<UserDto | null | 'offline'> {
  if (!(await session.get())) return null;
  try {
    return (await api.me()).user;
  } catch (e) {
    return (e as { offline?: boolean }).offline === true ? 'offline' : null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    const result = await loadUser();
    setOffline(result === 'offline');
    if (result !== 'offline') setUser(result);
  }, []);

  useEffect(() => {
    let active = true;
    loadUser().then((result) => {
      if (!active) return;
      setOffline(result === 'offline');
      if (result !== 'offline') setUser(result);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  // Once signed in, register this phone for result notifications.
  useEffect(() => {
    if (user?.notify) registerForPush().catch(() => undefined);
  }, [user?.id, user?.notify]);

  const signedIn = useCallback(async (result: SignInResult) => {
    await session.set(result.token);
    setUser(result.user);
  }, []);

  const signOut = useCallback(async () => {
    await api.logOut().catch(() => undefined);
    await session.clear();
    await forgetGoogleAccount();
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, loading, offline, signedIn, signOut, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
