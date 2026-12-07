import type { User } from "../core/types.js";
import type { LoginInput, RegisterInput } from "../core/authSchemas.js";
import { AppError } from "../core/appError.js";
import { sessionRepository } from "../repositories/security.js";
import { audit } from "./auditService.js";
import { authenticateSession, SESSION_COOKIE } from "./sessionService.js";
import { changePassword, forgotPassword, login, logout, register, resetPassword, safeIdentity } from "./authService.js";
import { createSupabaseAuthProviderFromEnv } from "./supabaseAuthProvider.js";

export type RequestMetadata = { ip?: string; userAgent?: string };
/** Cookie name → value to be set as HttpOnly session cookies. */
export type AuthCookies = Record<string, string>;
export type AuthContext = { user: User; session: { id: string; accessToken?: string } };
export type Identity = Awaited<ReturnType<typeof safeIdentity>>;
export type SignedIn = { cookies: AuthCookies; identity: Identity };
export type SessionSummary = { id: string; createdAt: string; expiresAt: string; lastSeenAt: string; userAgent?: string; current: boolean };

export interface AuthProvider {
  readonly name: "local" | "supabase";
  /** Every cookie name this provider may set, so logout can clear all of them. */
  readonly cookieNames: readonly string[];
  register(input: RegisterInput, metadata: RequestMetadata): Promise<SignedIn | { confirmationRequired: true }>;
  login(input: LoginInput, metadata: RequestMetadata): Promise<SignedIn>;
  /** Resolves the request's cookies to a user. May return refreshed cookies to be written back. */
  authenticate(cookies: Record<string, string | undefined>): Promise<(AuthContext & { cookies?: AuthCookies }) | null>;
  logout(auth: AuthContext): Promise<void>;
  /** Returns new cookies when the current session is rotated. */
  changePassword(auth: AuthContext, currentPassword: string, newPassword: string, metadata: RequestMetadata): Promise<AuthCookies | undefined>;
  /** Returns the raw reset token only where tests may read it (local provider). */
  forgotPassword(email: string): Promise<string | undefined>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  /** Supabase's default e-mail links return a session in the URL instead of a token hash. */
  resetPasswordWithRecoverySession(accessToken: string, newPassword: string): Promise<void>;
  adoptSession(accessToken: string, refreshToken: string): Promise<SignedIn>;
  confirmEmail(tokenHash: string, type: "email" | "signup"): Promise<SignedIn>;
  resendConfirmation(email: string): Promise<void>;
  listSessions(auth: AuthContext): Promise<SessionSummary[]>;
  revokeOtherSessions(auth: AuthContext): Promise<void>;
}

const notSupported = () => new AppError(404, "NOT_SUPPORTED", "Recurso indisponível neste modo de autenticação.");

/** Cofrin's own Argon2id + revocable session implementation, used in tests and offline development. */
export const localAuthProvider: AuthProvider = {
  name: "local",
  cookieNames: [SESSION_COOKIE],
  async register(input, metadata) {
    const result = await register(input, metadata);
    return { cookies: { [SESSION_COOKIE]: result.token }, identity: result.identity };
  },
  async login(input, metadata) {
    const result = await login(input, metadata);
    return { cookies: { [SESSION_COOKIE]: result.token }, identity: result.identity };
  },
  async authenticate(cookies) {
    return authenticateSession(cookies[SESSION_COOKIE]);
  },
  logout: (auth) => logout(auth.session.id, auth.user.id),
  async changePassword(auth, currentPassword, newPassword, metadata) {
    const result = await changePassword(auth.user.id, auth.session.id, currentPassword, newPassword, metadata);
    return { [SESSION_COOKIE]: result.token };
  },
  forgotPassword,
  resetPassword,
  async resetPasswordWithRecoverySession() { throw notSupported(); },
  async adoptSession() { throw notSupported(); },
  async confirmEmail() { throw notSupported(); },
  async resendConfirmation() { throw notSupported(); },
  async listSessions(auth) {
    const sessions = await sessionRepository.listByUserId(auth.user.id);
    return sessions
      .filter((session) => !session.revokedAt && Date.parse(session.expiresAt) > Date.now())
      .map((session) => ({ id: session.id, createdAt: session.createdAt, expiresAt: session.expiresAt, lastSeenAt: session.lastSeenAt, userAgent: session.userAgentMetadata, current: session.id === auth.session.id }));
  },
  async revokeOtherSessions(auth) {
    await sessionRepository.revokeAllByUserId(auth.user.id, auth.session.id);
    audit("SESSION_REVOKED", auth.user.id, { exceptCurrent: true });
  },
};

let selected: AuthProvider | undefined;

export function authProvider(): AuthProvider {
  if (selected) return selected;
  const name = process.env.AUTH_PROVIDER ?? "local";
  if (name === "local") return (selected = localAuthProvider);
  if (name === "supabase") return (selected = createSupabaseAuthProviderFromEnv());
  throw new Error(`AUTH_PROVIDER inválido: ${name}. Use local ou supabase.`);
}

export function setAuthProviderForTests(provider?: AuthProvider) { selected = provider; }
