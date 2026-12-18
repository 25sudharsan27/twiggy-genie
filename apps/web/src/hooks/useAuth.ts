import { useEffect, useState } from 'react';
import type { User } from '../types';
import { TOKEN_KEY } from '../constants';
import { api } from '../lib/api';

/** Token in localStorage + the current user; a rejected token logs out automatically. */
export function useAuth() {
  const [token, setToken] = useState<string | null>(localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (!token) return;
    api.me(token).then(setUser).catch(() => logout());
  }, [token]);

  function login(t: string) {
    localStorage.setItem(TOKEN_KEY, t);
    setToken(t);
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
  }

  return { token, user, setUser, login, logout };
}
