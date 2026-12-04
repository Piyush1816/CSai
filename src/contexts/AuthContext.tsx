import React, { createContext, useCallback, useContext, useState } from 'react';
import { apiFetch, setApiAuthToken } from '../services/api';
import type { AuthUser } from '../types/cloudshield';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isDemoSession: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string,
    includeDemoData?: boolean
  ) => Promise<void>;
  launchDemo: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isDemoSession, setIsDemoSession] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const applySession = useCallback(
    (nextToken: string, nextUser: AuthUser, demoFlag = false) => {
      setApiAuthToken(nextToken);
      setToken(nextToken);
      setUser(nextUser);
      setIsDemoSession(demoFlag);
    },
    []
  );

  const login = useCallback(
    async (email: string, password: string) => {
      setIsLoading(true);
      try {
        const resp = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        applySession(resp.token, resp.user, false);
      } finally {
        setIsLoading(false);
      }
    },
    [applySession]
  );

  const register = useCallback(
    async (name: string, email: string, password: string, includeDemoData = true) => {
      setIsLoading(true);
      try {
        const resp = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, includeDemoData }),
        });
        applySession(resp.token, resp.user, false);
      } finally {
        setIsLoading(false);
      }
    },
    [applySession]
  );

  const launchDemo = useCallback(async () => {
    setIsLoading(true);
    try {
      const resp = await apiFetch<{
        token: string;
        user: AuthUser;
        isDemoSession?: boolean;
      }>('/api/auth/demo', {
        method: 'POST',
      });
      applySession(resp.token, resp.user, Boolean(resp.isDemoSession ?? true));
    } finally {
      setIsLoading(false);
    }
  }, [applySession]);

  const logout = useCallback(() => {
    setApiAuthToken(null);
    setToken(null);
    setUser(null);
    setIsDemoSession(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isDemoSession,
        isLoading,
        login,
        register,
        launchDemo,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
