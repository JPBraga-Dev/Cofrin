import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../core/appError.js";
import { forgotPasswordSchema, loginSchema, passwordChangeSchema, registerSchema } from "../core/authSchemas.js";
import { anonymousSupabaseClient, cofrinRpc, requestSupabase } from "../infrastructure/supabaseClient.js";
import { safeIdentity } from "../services/authService.js";
import { audit } from "../services/auditService.js";
import { normalizeEmail, requireAvailableUsername, validateUsernameSyntax } from "../services/identityService.js";
import { authenticateSupabase, cacheRemoteProfile, loadRemoteProfile, rejectSupabaseError, validatedSupabaseUser, type RemoteProfile, type RemoteSession } from "../services/supabaseIdentity.js";

export const authCookieSecret = process.env.AUTH_COOKIE_SECRET ?? randomBytes(48).toString("base64url");
const recoveryCookie = "cofrin_recovery";
const recoveryOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", signed: true });
const appOrigin = () => new URL(process.env.PUBLIC_APP_ORIGIN ?? "http://localhost:5173").origin;
const callbackUrl = (flow: "signup" | "recovery") => `${appOrigin()}/api/auth/callback?flow=${flow}`;
const pendingConfirmation = (res: Response) => res.status(202).json({ data: { confirmationRequired: true, message: "Confira seu e-mail e abra o link de confirmação neste navegador. Depois, entre no Cofrin." } });

async function activateSession(req: Request) {
  const identity = await authenticateSupabase(req.get("user-agent"));
  if (!identity) throw new AppError(401, "SESSION_EXPIRED", "Sua sessão expirou. Entre novamente.");
  req.auth = identity;
  return safeIdentity(identity.user.id, true);
}

export async function registerAccount(req: Request, res: Response) {
  const input = registerSchema.parse(req.body);
  const username = await requireAvailableUsername(input.username);
  const email = normalizeEmail(input.email);
  const client = requestSupabase();
  // Existing shared Auth users explicitly enroll only after proving their password.
  const existing = await client.auth.signInWithPassword({ email, password: input.password });
  if (!existing.error && existing.data.user) {
    if (!existing.data.user.email_confirmed_at) throw new AppError(401, "EMAIL_NOT_CONFIRMED", "Confirme seu e-mail antes de entrar.");
    cacheRemoteProfile(await cofrinRpc<RemoteProfile>("cofrin_enroll", { p_display_name: input.displayName, p_username: username }));
    const identity = await activateSession(req);
    audit("REGISTER_SUCCESS", req.auth!.user.id);
    return res.status(201).json({ data: identity });
  }
  if (existing.error && !["invalid_credentials", "email_not_confirmed"].includes(existing.error.code ?? "")) rejectSupabaseError(existing.error);
  const { data, error } = await client.auth.signUp({ email, password: input.password, options: {
    emailRedirectTo: callbackUrl("signup"), data: { cofrin_registration: { displayName: input.displayName, username } },
  } });
  if (error?.code === "weak_password") throw new AppError(400, "PASSWORD_INVALID", "Escolha uma senha mais forte.");
  rejectSupabaseError(error);
  if (!data.session) return pendingConfirmation(res);
  cacheRemoteProfile(await cofrinRpc<RemoteProfile>("cofrin_enroll", { p_display_name: input.displayName, p_username: username }));
  const identity = await activateSession(req);
  audit("REGISTER_SUCCESS", req.auth!.user.id);
  return res.status(201).json({ data: identity });
}

export async function loginAccount(req: Request, res: Response) {
  const input = loginSchema.parse(req.body);
  const { error } = await requestSupabase().auth.signInWithPassword({ email: normalizeEmail(input.email), password: input.password });
  rejectSupabaseError(error);
  if (!await loadRemoteProfile()) {
    const logout = await requestSupabase().auth.signOut({ scope: "local" });
    rejectSupabaseError(logout.error);
    throw new AppError(403, "COFRIN_PROFILE_REQUIRED", "Você ainda não tem um perfil Cofrin. Use Criar conta com seu e-mail e senha para ativá-lo.");
  }
  const identity = await activateSession(req);
  audit("LOGIN_SUCCESS", req.auth!.user.id);
  res.json({ data: identity });
}

export async function authCallback(req: Request, res: Response) {
  try {
    if (typeof req.query.code !== "string" || req.query.code.length > 2048)
      throw new AppError(400, "AUTH_LINK_INVALID", "Link inválido ou expirado.");
    const { data, error } = await requestSupabase().auth.exchangeCodeForSession(req.query.code);
    rejectSupabaseError(error);
    const user = await validatedSupabaseUser();
    if (!user) throw new AppError(401, "AUTH_LINK_INVALID", "Link inválido ou expirado.");
    if (req.query.flow === "signup" && !await loadRemoteProfile()) {
      // Metadata supplies display text only; membership is persisted by an RLS-protected self-enrollment.
      const registration = z.object({ displayName: z.string().trim().min(1).max(80), username: z.string() }).safeParse(user.user_metadata.cofrin_registration);
      if (!registration.success) throw new AppError(400, "COFRIN_PROFILE_REQUIRED", "Complete seu cadastro no Cofrin.");
      const username = validateUsernameSyntax(registration.data.username);
      cacheRemoteProfile(await cofrinRpc<RemoteProfile>("cofrin_enroll", { p_display_name: registration.data.displayName, p_username: username }));
    }
    await activateSession(req);
    if ("redirectType" in data && data.redirectType === "recovery" && req.query.flow === "recovery") {
      res.cookie(recoveryCookie, `${req.auth!.session.id}:${Date.now() + 20 * 60_000}`, { ...recoveryOptions(), maxAge: 20 * 60_000 });
      return res.redirect(303, `${appOrigin()}/reset-password`);
    }
    return res.redirect(303, `${appOrigin()}/dashboard`);
  } catch (error) {
    if (!(error instanceof AppError) && !(error instanceof z.ZodError)) throw error;
    const code = error instanceof AppError ? error.code : "AUTH_LINK_INVALID";
    return res.redirect(303, `${appOrigin()}/login?authError=${encodeURIComponent(code)}`);
  }
}

export async function logoutAccount(req: Request, res: Response) {
  await cofrinRpc("cofrin_revoke_sessions", { p_only_id: req.auth!.session.id });
  const { error } = await requestSupabase().auth.signOut({ scope: "local" });
  rejectSupabaseError(error);
  res.clearCookie(recoveryCookie, recoveryOptions());
  audit("LOGOUT", req.auth!.user.id);
  res.status(204).send();
}

export async function requestPasswordReset(req: Request, res: Response) {
  const { email } = forgotPasswordSchema.parse(req.body);
  const { error } = await requestSupabase().auth.resetPasswordForEmail(normalizeEmail(email), { redirectTo: callbackUrl("recovery") });
  rejectSupabaseError(error);
  res.json({ data: { message: "Se existir uma conta com esse e-mail, enviaremos instruções. Abra o link neste navegador." } });
}

export async function resendConfirmation(req: Request, res: Response) {
  const { email } = forgotPasswordSchema.parse(req.body);
  const { error } = await requestSupabase().auth.resend({ type: "signup", email: normalizeEmail(email), options: { emailRedirectTo: callbackUrl("signup") } });
  rejectSupabaseError(error);
  res.json({ data: { message: "Se houver um cadastro pendente, enviaremos outro link. Abra-o neste navegador." } });
}

export async function changeAccountPassword(req: Request, res: Response) {
  const input = passwordChangeSchema.parse(req.body);
  const proof = anonymousSupabaseClient();
  const verified = await proof.auth.signInWithPassword({ email: req.auth!.user.emailNormalized, password: input.currentPassword });
  if (verified.error) {
    if (!verified.error.status || verified.error.status >= 500 || verified.error.status === 429) rejectSupabaseError(verified.error);
    throw new AppError(401, "CURRENT_PASSWORD_INVALID", "A senha atual está incorreta.");
  }
  // Revoke the temporary credential-check session, not the request's session.
  const signedOut = await proof.auth.signOut({ scope: "local" });
  rejectSupabaseError(signedOut.error);
  const { error } = await requestSupabase().auth.updateUser({ password: input.newPassword });
  rejectSupabaseError(error);
  await cofrinRpc("cofrin_revoke_sessions", { p_except_id: req.auth!.session.id });
  audit("PASSWORD_CHANGED", req.auth!.user.id);
  res.status(204).send();
}

export async function completePasswordReset(req: Request, res: Response) {
  const input = passwordChangeSchema.pick({ newPassword: true }).parse(req.body);
  const authenticated = await authenticateSupabase(req.get("user-agent"));
  if (!authenticated) throw new AppError(401, "RESET_TOKEN_INVALID", "Este link é inválido ou expirou.");
  const grant: unknown = req.signedCookies?.[recoveryCookie];
  const [sessionId, expires] = typeof grant === "string" ? grant.split(":") : [];
  if (sessionId !== authenticated.session.id || !expires || Number(expires) <= Date.now())
    throw new AppError(400, "RESET_TOKEN_INVALID", "Abra um link de recuperação válido neste navegador.");
  const { error } = await requestSupabase().auth.updateUser({ password: input.newPassword });
  rejectSupabaseError(error);
  await cofrinRpc("cofrin_revoke_sessions");
  const logout = await requestSupabase().auth.signOut({ scope: "local" });
  rejectSupabaseError(logout.error);
  res.clearCookie(recoveryCookie, recoveryOptions());
  audit("PASSWORD_RESET_COMPLETED", authenticated.user.id);
  res.status(204).send();
}

export async function listSessions(req: Request, res: Response) {
  const sessions = await cofrinRpc<RemoteSession[]>("cofrin_list_sessions");
  res.json({ data: sessions.map((item) => ({ id: item.id, createdAt: item.created_at, expiresAt: item.expires_at, lastSeenAt: item.last_seen_at, userAgent: item.user_agent, current: item.id === req.auth!.session.id })) });
}
export async function revokeOtherSessions(req: Request, res: Response) {
  await cofrinRpc("cofrin_revoke_sessions", { p_except_id: req.auth!.session.id });
  audit("SESSION_REVOKED", req.auth!.user.id, { exceptCurrent: true });
  res.status(204).send();
}
