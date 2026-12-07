import { createHash, randomUUID } from "node:crypto";
import { createClient, isAuthApiError, type AuthError, type Session as SupabaseSession, type SupabaseClient, type User as SupabaseUser } from "@supabase/supabase-js";
import { AppError } from "../core/appError.js";
import type { User } from "../core/types.js";
import { mockDatabase } from "../data/mockDatabase.js";
import { profileRepository, userRepository } from "../repositories/security.js";
import type { AuthContext, AuthCookies, AuthProvider, SignedIn } from "./authProvider.js";
import { audit } from "./auditService.js";
import { safeIdentity } from "./authService.js";
import { normalizeEmail, normalizeUsername, RESERVED_USERNAMES } from "./identityService.js";

export const ACCESS_COOKIE = "cofrin_access";
export const REFRESH_COOKIE = "cofrin_refresh";

type Auth = SupabaseClient["auth"];
/** The subset of supabase-js used here, so tests can provide a fake. */
export type SupabaseAuthClients = {
  /** A fresh, stateless public client per operation: sessions are never shared between requests. */
  publicAuth: () => Pick<Auth, "signUp" | "signInWithPassword" | "verifyOtp" | "resetPasswordForEmail" | "refreshSession" | "resend" | "getUser">;
  admin: Pick<Auth["admin"], "signOut" | "updateUserById">;
};

export function createSupabaseAuthProviderFromEnv(): AuthProvider {
  const url = process.env.SUPABASE_URL;
  const publicKey = process.env.SUPABASE_ANON_KEY;
  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publicKey || !secretKey)
    throw new Error("AUTH_PROVIDER=supabase exige SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY no backend.");
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const admin = createClient(url, secretKey, options).auth.admin;
  return createSupabaseAuthProvider({ publicAuth: () => createClient(url, publicKey, options).auth, admin });
}

const appOrigin = () => process.env.PUBLIC_APP_ORIGIN ?? "http://localhost:5173";
const tokenKey = (token: string) => createHash("sha256").update(token).digest("hex");
const cookiesOf = (session: SupabaseSession): AuthCookies => ({ [ACCESS_COOKIE]: session.access_token, [REFRESH_COOKIE]: session.refresh_token });

/** Claims of a JWT that Supabase already validated; never used to trust a token on its own. */
type Claims = { session_id?: unknown; exp?: unknown; amr?: unknown };
function claimsOf(accessToken: string): Claims {
  try { return JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Claims; }
  catch { return {}; }
}
const EMAIL_LINK_WINDOW_MS = 60 * 60 * 1000;
// Supabase labels a session opened from an e-mail link "otp" (recovery links included, verified against
// the real service); "recovery" and "magiclink" are accepted in case that labelling changes.
const EMAIL_LINK_METHODS = new Set(["otp", "recovery", "magiclink"]);
/**
 * True when the session was opened from an e-mail link within the last hour, i.e. its holder proved
 * control of the inbox. A password sign-in never qualifies, so a stolen ordinary session cannot reset.
 */
function openedByRecentEmailLink(accessToken: string) {
  const { amr } = claimsOf(accessToken);
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (!entry || typeof entry !== "object") return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    return typeof method === "string" && EMAIL_LINK_METHODS.has(method) && typeof timestamp === "number" && Date.now() - timestamp * 1000 < EMAIL_LINK_WINDOW_MS;
  });
}
function sessionIdOf(accessToken: string) {
  const { session_id: sessionId } = claimsOf(accessToken);
  return typeof sessionId === "string" ? sessionId : tokenKey(accessToken).slice(0, 32);
}

function translate(error: AuthError, context: "login" | "register" | "password" | "token" | "email"): AppError {
  if (!isAuthApiError(error)) {
    console.error({ event: "supabase-auth-unreachable", name: error.name, message: error.message });
    return new AppError(503, "AUTH_UNAVAILABLE", "O serviço de autenticação está indisponível. Tente novamente em instantes.");
  }
  switch (error.code) {
    case "invalid_credentials":
      return context === "password"
        ? new AppError(401, "CURRENT_PASSWORD_INVALID", "A senha atual está incorreta.")
        : new AppError(401, "AUTH_INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
    case "email_not_confirmed":
      return new AppError(403, "EMAIL_NOT_CONFIRMED", "Confirme seu e-mail antes de entrar. Procure o link na sua caixa de entrada.");
    case "user_already_exists": case "email_exists":
      return new AppError(409, "EMAIL_TAKEN", "Já existe uma conta com esse e-mail.");
    case "weak_password":
      return new AppError(400, "PASSWORD_INVALID", "Essa senha é fraca demais. Escolha outra mais longa ou menos comum.");
    case "same_password":
      return new AppError(400, "PASSWORD_INVALID", "A nova senha precisa ser diferente da atual.");
    case "email_address_invalid":
      return new AppError(400, "VALIDATION_ERROR", "E-mail inválido.");
    case "otp_expired": case "flow_state_expired": case "flow_state_not_found":
      return context === "email"
        ? new AppError(400, "CONFIRMATION_INVALID", "Este link de confirmação é inválido ou expirou. Peça um novo.")
        : new AppError(400, "RESET_TOKEN_INVALID", "Este link é inválido ou expirou.");
    case "over_email_send_rate_limit":
      return new AppError(429, "EMAIL_RATE_LIMITED", "Muitos e-mails enviados. Aguarde alguns minutos e tente de novo.");
    case "over_request_rate_limit":
      return new AppError(429, "AUTH_RATE_LIMITED", "Muitas tentativas. Aguarde alguns minutos.");
    case "email_address_not_authorized":
      return new AppError(503, "EMAIL_DELIVERY_UNAVAILABLE", "O envio de e-mails do Cofrin ainda não está configurado para este endereço.");
    case "signup_disabled":
      return new AppError(403, "SIGNUP_DISABLED", "Novos cadastros estão desativados no momento.");
    default:
      console.error({ event: "supabase-auth-error", status: error.status, code: error.code });
      return new AppError(502, "AUTH_PROVIDER_ERROR", "Não foi possível concluir a autenticação agora.");
  }
}

function usernameBase(user: SupabaseUser) {
  const fromMetadata = typeof user.user_metadata?.username === "string" ? normalizeUsername(user.user_metadata.username) : "";
  if (/^[a-z0-9_.]{3,30}$/.test(fromMetadata)) return fromMetadata;
  const fromEmail = normalizeUsername((user.email ?? "").split("@")[0]).replace(/[^a-z0-9_.]/g, "").slice(0, 24);
  return fromEmail.length >= 3 ? fromEmail : "usuario";
}
async function freeUsername(user: SupabaseUser) {
  const base = usernameBase(user);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 24)}${Math.floor(Math.random() * 1_000_000)}`;
    if (!RESERVED_USERNAMES.has(candidate) && !(await profileRepository.findByUsername(candidate))) return candidate;
  }
  return `u${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

/**
 * Supabase owns credentials; Cofrin keeps the user, profile and default account under the same id.
 * They are (re)created on demand, which also covers a temporary preview whose memory was wiped.
 */
export async function ensureLocalIdentity(remote: SupabaseUser): Promise<User> {
  const stamp = new Date().toISOString();
  const emailNormalized = normalizeEmail(remote.email ?? "");
  let user = await userRepository.findById(remote.id);
  if (!user) {
    user = await userRepository.create({ id: remote.id, emailNormalized, passwordHash: "", status: "ACTIVE", emailVerifiedAt: remote.email_confirmed_at ?? undefined, createdAt: remote.created_at ?? stamp, updatedAt: stamp });
  } else if (user.emailNormalized !== emailNormalized || (!user.emailVerifiedAt && remote.email_confirmed_at)) {
    user = (await userRepository.update(user.id, { emailNormalized, emailVerifiedAt: remote.email_confirmed_at ?? user.emailVerifiedAt, updatedAt: stamp })) ?? user;
  }
  if (!(await profileRepository.findByUserId(remote.id))) {
    const displayName = typeof remote.user_metadata?.displayName === "string" && remote.user_metadata.displayName.trim()
      ? remote.user_metadata.displayName.trim().slice(0, 80)
      : (remote.email ?? "Pessoa").split("@")[0].slice(0, 80);
    await profileRepository.create({ userId: remote.id, displayName, username: await freeUsername(remote), avatarVersion: 0, coverVersion: 0, createdAt: stamp, updatedAt: stamp });
  }
  if (!mockDatabase.accounts.some((account) => account.userId === remote.id))
    mockDatabase.accounts.push({ id: randomUUID(), userId: remote.id, name: "Conta principal", type: "CHECKING", initialBalance: 0, createdAt: stamp, updatedAt: stamp });
  return user;
}

const VERIFIED_TTL_MS = 30_000;
const MAX_CACHED = 5_000;

export function createSupabaseAuthProvider(clients: SupabaseAuthClients): AuthProvider {
  /** Short cache of validated access tokens, so each API call does not hit Supabase. */
  const verified = new Map<string, { remote: SupabaseUser; until: number }>();
  const remember = (accessToken: string, remote: SupabaseUser) => {
    if (verified.size >= MAX_CACHED) verified.clear();
    // Never trust a cached token past its own expiry.
    const { exp } = claimsOf(accessToken);
    const until = Math.min(Date.now() + VERIFIED_TTL_MS, typeof exp === "number" ? exp * 1000 : 0);
    if (until > Date.now()) verified.set(tokenKey(accessToken), { remote, until });
  };
  const forget = (accessToken?: string) => { if (accessToken) verified.delete(tokenKey(accessToken)); };

  async function contextFor(remote: SupabaseUser, accessToken: string): Promise<AuthContext | null> {
    const user = await ensureLocalIdentity(remote);
    if (user.status !== "ACTIVE") return null;
    return { user, session: { id: sessionIdOf(accessToken), accessToken } };
  }
  async function signedIn(remote: SupabaseUser, session: SupabaseSession): Promise<SignedIn> {
    const user = await ensureLocalIdentity(remote);
    if (user.status !== "ACTIVE") {
      await clients.admin.signOut(session.access_token, "local");
      throw new AppError(401, "AUTH_INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
    }
    remember(session.access_token, remote);
    return { cookies: cookiesOf(session), identity: await safeIdentity(remote.id, true) };
  }

  return {
    name: "supabase",
    cookieNames: [ACCESS_COOKIE, REFRESH_COOKIE],

    async register(input) {
      const email = normalizeEmail(input.email);
      const { data, error } = await clients.publicAuth().signUp({
        email, password: input.password,
        options: { data: { displayName: input.displayName.trim(), username: input.username }, emailRedirectTo: `${appOrigin()}/auth/confirm` },
      });
      if (error) throw translate(error, "register");
      // With e-mail confirmation on, an existing address gets a fake user without identities.
      // Answer exactly as for a new account, so registration does not reveal who has one.
      if (!data.user || !data.user.identities?.length) return { confirmationRequired: true };
      await ensureLocalIdentity(data.user);
      audit("REGISTER_SUCCESS", data.user.id);
      if (data.session) return signedIn(data.user, data.session);
      return { confirmationRequired: true };
    },

    async login(input) {
      const { data, error } = await clients.publicAuth().signInWithPassword({ email: normalizeEmail(input.email), password: input.password });
      if (error || !data.session || !data.user) {
        if (error && isAuthApiError(error) && error.code === "invalid_credentials") audit("LOGIN_FAILED", undefined);
        throw error ? translate(error, "login") : new AppError(401, "AUTH_INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
      }
      const result = await signedIn(data.user, data.session);
      await userRepository.update(data.user.id, { lastLoginAt: new Date().toISOString() });
      audit("LOGIN_SUCCESS", data.user.id);
      return result;
    },

    async authenticate(cookies) {
      const accessToken = cookies[ACCESS_COOKIE];
      const refreshToken = cookies[REFRESH_COOKIE];
      if (accessToken && accessToken.length <= 8_192) {
        const cached = verified.get(tokenKey(accessToken));
        if (cached && cached.until > Date.now()) return contextFor(cached.remote, accessToken);
        const { data, error } = await clients.publicAuth().getUser(accessToken);
        if (!error && data.user) { remember(accessToken, data.user); return contextFor(data.user, accessToken); }
        forget(accessToken);
        if (error && !isAuthApiError(error)) throw translate(error, "login");
      }
      if (refreshToken && refreshToken.length <= 1_024) {
        const { data, error } = await clients.publicAuth().refreshSession({ refresh_token: refreshToken });
        if (error && !isAuthApiError(error)) throw translate(error, "login");
        if (!error && data.session && data.user) {
          remember(data.session.access_token, data.user);
          const context = await contextFor(data.user, data.session.access_token);
          return context && { ...context, cookies: cookiesOf(data.session) };
        }
      }
      return null;
    },

    async logout(auth) {
      forget(auth.session.accessToken);
      if (auth.session.accessToken) await clients.admin.signOut(auth.session.accessToken, "local");
      audit("LOGOUT", auth.user.id);
    },

    async changePassword(auth, currentPassword, newPassword) {
      const check = await clients.publicAuth().signInWithPassword({ email: auth.user.emailNormalized, password: currentPassword });
      if (check.error || !check.data.session) throw check.error ? translate(check.error, "password") : new AppError(401, "CURRENT_PASSWORD_INVALID", "A senha atual está incorreta.");
      // That sign-in was only a check: drop the session it created.
      await clients.admin.signOut(check.data.session.access_token, "local");
      const { error } = await clients.admin.updateUserById(auth.user.id, { password: newPassword });
      if (error) throw translate(error, "password");
      if (auth.session.accessToken) await clients.admin.signOut(auth.session.accessToken, "others");
      verified.clear();
      audit("PASSWORD_CHANGED", auth.user.id);
      return undefined;
    },

    async forgotPassword(email) {
      const { error } = await clients.publicAuth().resetPasswordForEmail(normalizeEmail(email), { redirectTo: `${appOrigin()}/reset-password` });
      if (error) {
        const translated = translate(error, "email");
        // Delivery and rate problems are about the service, not the address; anything else is answered as success.
        if (translated.status === 429 || translated.status === 503) throw translated;
      }
      return undefined;
    },

    async resetPassword(tokenHash, newPassword) {
      const { data, error } = await clients.publicAuth().verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error || !data.user || !data.session) throw error && !isAuthApiError(error) ? translate(error, "token") : new AppError(400, "RESET_TOKEN_INVALID", "Este link é inválido ou expirou.");
      const updated = await clients.admin.updateUserById(data.user.id, { password: newPassword });
      if (updated.error) throw translate(updated.error, "password");
      await clients.admin.signOut(data.session.access_token, "global");
      verified.clear();
      audit("PASSWORD_RESET_COMPLETED", data.user.id);
    },

    async resetPasswordWithRecoverySession(accessToken, newPassword) {
      const { data, error } = await clients.publicAuth().getUser(accessToken);
      if (error && !isAuthApiError(error)) throw translate(error, "token");
      // Only a session born from an e-mail link may set a password without the current one.
      if (error || !data.user || !openedByRecentEmailLink(accessToken)) {
        console.warn({ event: "reset-session-rejected", reason: error ? `supabase:${error.code ?? error.status}` : "not-an-email-link" });
        throw new AppError(400, "RESET_TOKEN_INVALID", "Este link é inválido ou expirou.");
      }
      const updated = await clients.admin.updateUserById(data.user.id, { password: newPassword });
      if (updated.error) throw translate(updated.error, "password");
      await clients.admin.signOut(accessToken, "global");
      verified.clear();
      audit("PASSWORD_RESET_COMPLETED", data.user.id);
    },

    async adoptSession(accessToken, refreshToken) {
      const { data, error } = await clients.publicAuth().getUser(accessToken);
      if (error && !isAuthApiError(error)) throw translate(error, "email");
      if (error || !data.user) throw new AppError(400, "CONFIRMATION_INVALID", "Este link de confirmação é inválido ou expirou. Peça um novo.");
      const user = await ensureLocalIdentity(data.user);
      if (user.status !== "ACTIVE") throw new AppError(401, "AUTH_INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
      remember(accessToken, data.user);
      audit("EMAIL_CONFIRMED", data.user.id);
      return { cookies: { [ACCESS_COOKIE]: accessToken, [REFRESH_COOKIE]: refreshToken }, identity: await safeIdentity(data.user.id, true) };
    },

    async confirmEmail(tokenHash, type) {
      const { data, error } = await clients.publicAuth().verifyOtp({ token_hash: tokenHash, type });
      if (error || !data.user || !data.session) throw error ? translate(error, "email") : new AppError(400, "CONFIRMATION_INVALID", "Este link de confirmação é inválido ou expirou. Peça um novo.");
      audit("EMAIL_CONFIRMED", data.user.id);
      return signedIn(data.user, data.session);
    },

    async resendConfirmation(email) {
      const { error } = await clients.publicAuth().resend({ type: "signup", email: normalizeEmail(email), options: { emailRedirectTo: `${appOrigin()}/auth/confirm` } });
      if (error) {
        const translated = translate(error, "email");
        if (translated.status === 429 || translated.status === 503) throw translated;
      }
    },

    async listSessions(auth) {
      // Supabase does not list a user's sessions through its public API; show the current one.
      const now = new Date().toISOString();
      return [{ id: auth.session.id, createdAt: auth.user.lastLoginAt ?? auth.user.createdAt, expiresAt: now, lastSeenAt: now, current: true }];
    },

    async revokeOtherSessions(auth) {
      if (auth.session.accessToken) await clients.admin.signOut(auth.session.accessToken, "others");
      verified.clear();
      audit("SESSION_REVOKED", auth.user.id, { exceptCurrent: true });
    },
  };
}
