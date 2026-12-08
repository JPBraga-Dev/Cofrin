import { randomUUID } from "node:crypto";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { z } from "zod";
import { mockDatabase } from "../data/mockDatabase.js";
import type { Profile, Session } from "../core/types.js";
import { AppError } from "../core/appError.js";
import { cofrinRpc, requestSupabase } from "../infrastructure/supabaseClient.js";
import { hasPostgresTransaction } from "../infrastructure/postgresDatabase.js";

export type RemoteProfile = {
  user_id: string; display_name: string; username: string; bio: string | null;
  avatar_path: string | null; avatar_version: number; cover_path: string | null; cover_version: number;
  created_at: string; updated_at: string;
};
export type RemoteSession = { id: string; user_id: string; created_at: string; expires_at: string; last_seen_at: string; revoked_at: string | null; user_agent: string | null };

export function cacheRemoteProfile(remote: RemoteProfile): Profile {
  const profile: Profile = { userId: remote.user_id, displayName: remote.display_name, username: remote.username, bio: remote.bio ?? undefined,
    avatarPath: remote.avatar_path ?? undefined, avatarVersion: remote.avatar_version, coverPath: remote.cover_path ?? undefined,
    coverVersion: remote.cover_version, createdAt: remote.created_at, updatedAt: remote.updated_at };
  const existing = mockDatabase.profiles.find((item) => item.userId === profile.userId);
  if (existing) Object.assign(existing, profile); else mockDatabase.profiles.push(profile);
  return existing ?? profile;
}

export async function loadRemoteProfile(userId?: string) {
  if (userId && hasPostgresTransaction()) return mockDatabase.profiles.find((profile) => profile.userId === userId);
  const remote = await cofrinRpc<RemoteProfile | null>("cofrin_profile", { p_user_id: userId ?? null });
  return remote ? cacheRemoteProfile(remote) : undefined;
}

export async function saveRemoteProfile(profile: Profile) {
  const remote = await cofrinRpc<RemoteProfile>("cofrin_update_profile", { p_profile: {
    display_name: profile.displayName, username: profile.username, bio: profile.bio ?? null,
    avatar_path: profile.avatarPath ?? null, avatar_version: profile.avatarVersion,
    cover_path: profile.coverPath ?? null, cover_version: profile.coverVersion,
  } });
  return cacheRemoteProfile(remote);
}

export function rejectSupabaseError(error: { status?: number; code?: string } | null) {
  if (!error) return;
  if (error.code === "email_address_not_authorized" || error.code === "email_address_not_allowed")
    throw new AppError(503, "EMAIL_DELIVERY_RESTRICTED", "O envio padrão do Supabase está restrito aos e-mails da equipe do projeto. Use um e-mail autorizado para este teste.");
  if (error.code === "over_email_send_rate_limit")
    throw new AppError(429, "EMAIL_RATE_LIMITED", "O limite de envio de e-mails do Supabase foi atingido. Aguarde antes de solicitar outro link.");
  if (error.code === "same_password")
    throw new AppError(400, "PASSWORD_UNCHANGED", "Escolha uma senha diferente da atual.");
  if (error.code === "weak_password") throw new AppError(400, "PASSWORD_INVALID", "Escolha uma senha mais forte.");
  if (error.code === "email_not_confirmed") throw new AppError(401, "EMAIL_NOT_CONFIRMED", "Confirme seu e-mail antes de entrar.");
  if (error.status === 429) throw new AppError(429, "AUTH_RATE_LIMITED", "Muitas tentativas. Aguarde alguns minutos.");
  if (!error.status || error.status >= 500) throw new AppError(503, "AUTH_UNAVAILABLE", "O serviço de autenticação está indisponível. Tente novamente.");
  throw new AppError(401, "AUTH_INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
}

export async function validatedSupabaseUser() {
  const { data, error } = await requestSupabase().auth.getUser();
  if (error) {
    if (error.status && error.status < 500 && error.status !== 429) return null;
    rejectSupabaseError(error);
  }
  return data.user && !data.user.is_anonymous && data.user.email_confirmed_at ? data.user : null;
}

export function materializeIdentity(remote: SupabaseUser) {
  const email = remote.email!.trim().toLowerCase();
  const conflicting = mockDatabase.users.find((item) => item.emailNormalized === email && item.id !== remote.id);
  if (conflicting) throw new AppError(409, "ACCOUNT_MIGRATION_REQUIRED", "Esta conta possui dados locais. É necessário migrá-la antes de usar o Supabase.");
  let user = mockDatabase.users.find((item) => item.id === remote.id);
  if (user?.status === "DISABLED") throw new AppError(403, "ACCOUNT_DISABLED", "Esta conta está desativada.");
  if (!user) {
    user = { id: remote.id, emailNormalized: email, passwordHash: "supabase:external", status: "ACTIVE", createdAt: remote.created_at, updatedAt: remote.updated_at ?? remote.created_at, emailVerifiedAt: remote.email_confirmed_at };
    mockDatabase.users.push(user);
  } else { user.emailNormalized = email; user.emailVerifiedAt = remote.email_confirmed_at; }
  if (!mockDatabase.accounts.some((account) => account.userId === remote.id)) {
    const stamp = new Date().toISOString();
    mockDatabase.accounts.push({ id: randomUUID(), userId: remote.id, name: "Conta principal", type: "CHECKING", initialBalance: 0, createdAt: stamp, updatedAt: stamp });
  }
  return user;
}

export async function authenticateSupabase(userAgent?: string) {
  const user = await validatedSupabaseUser();
  if (!user) return null;
  const profile = await loadRemoteProfile();
  if (!profile) return null; // A shared Auth account does not grant Cofrin membership.
  const { data, error } = await requestSupabase().auth.getSession();
  rejectSupabaseError(error);
  if (!data.session) return null;
  let claims: { sub?: string; session_id?: string };
  try { claims = JSON.parse(Buffer.from(data.session.access_token.split(".")[1], "base64url").toString()); } catch { return null; }
  // The user was validated with getUser above; never trust the embedded cookie user.
  if (claims.sub !== user.id || !z.uuid().safeParse(claims.session_id).success) return null;
  const remote = await cofrinRpc<RemoteSession | null>("cofrin_touch_session", { p_session_id: claims.session_id, p_user_agent: userAgent?.slice(0, 180) ?? null });
  if (!remote || remote.revoked_at) return null;
  const session: Session = { id: remote.id, userId: remote.user_id, tokenHash: "", createdAt: remote.created_at,
    expiresAt: remote.expires_at, lastSeenAt: remote.last_seen_at, userAgentMetadata: remote.user_agent ?? undefined };
  return { user: materializeIdentity(user), session };
}
