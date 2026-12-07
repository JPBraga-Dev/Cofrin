import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AuthSession, Profile } from "./types";
import { api, ApiError } from "./api";

type AuthStatus = "INITIALIZING" | "AUTHENTICATED" | "UNAUTHENTICATED" | "ERROR";
type AuthContextValue = {
  status: AuthStatus;
  user: Profile | null;
  error: string | null;
  refreshIdentity: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  /** Resolves to a message when the account still needs e-mail confirmation. */
  register: (data: { displayName: string; username: string; email: string; password: string }) => Promise<{ confirmationMessage?: string }>;
  confirmEmail: (tokenHash: string, type: "email" | "signup") => Promise<void>;
  resendConfirmation: (email: string) => Promise<string>;
  logout: () => Promise<void>;
  forgotPassword: (email: string) => Promise<string>;
  resetPassword: (credential: { token: string } | { accessToken: string }, password: string) => Promise<void>;
  adoptSession: (accessToken: string, refreshToken: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  listSessions: () => Promise<AuthSession[]>;
  revokeOtherSessions: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("INITIALIZING");
  const [user, setUser] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped by every sign-in and sign-out. A session check that started before one of them is
  // stale: e.g. the initial check sent before a confirmation link set the cookie answers 401 late.
  const epoch = useRef(0);
  const signedIn = useCallback((profile: Profile) => { epoch.current += 1; setUser(profile); setError(null); setStatus("AUTHENTICATED"); }, []);
  const refreshIdentity = useCallback(async () => {
    const startedAt = epoch.current;
    setError(null);
    try {
      const profile = await api.authMe();
      if (startedAt !== epoch.current) return;
      setUser(profile); setStatus("AUTHENTICATED");
    }
    catch (cause) {
      if (startedAt !== epoch.current) return;
      if (cause instanceof ApiError && cause.status === 401) {
        setUser(null);
        setStatus("UNAUTHENTICATED");
        return;
      }
      setError(cause instanceof Error ? cause.message : "Não foi possível verificar sua sessão.");
      setUser((current) => {
        if (!current) setStatus("ERROR");
        return current;
      });
      throw cause;
    }
  }, []);
  useEffect(() => { void refreshIdentity().catch(() => undefined); }, [refreshIdentity]);
  const value = useMemo<AuthContextValue>(() => ({
    status, user, error, refreshIdentity,
    async login(email, password) { signedIn(await api.login(email, password)); },
    async register(data) {
      const result = await api.register(data);
      if ("confirmationRequired" in result) return { confirmationMessage: result.message };
      signedIn(result);
      return {};
    },
    async confirmEmail(tokenHash, type) { signedIn(await api.confirmEmail(tokenHash, type)); },
    async resendConfirmation(email) { return (await api.resendConfirmation(email)).message; },
    async logout() { try { await api.logout(); } finally { epoch.current += 1; setUser(null); setStatus("UNAUTHENTICATED"); } },
    async forgotPassword(email) { return (await api.forgotPassword(email)).message; },
    async resetPassword(credential, password) { await api.resetPassword(credential, password); },
    async adoptSession(accessToken, refreshToken) { signedIn(await api.adoptSession(accessToken, refreshToken)); },
    async changePassword(currentPassword, newPassword) { await api.changePassword(currentPassword, newPassword); await refreshIdentity(); },
    listSessions: api.listSessions,
    revokeOtherSessions: api.revokeOtherSessions,
  }), [status, user, refreshIdentity, signedIn]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error("useAuth precisa estar dentro de AuthProvider."); return value; }
