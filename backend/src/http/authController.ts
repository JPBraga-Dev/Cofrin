import type { Request, Response } from "express";
import { safeIdentity } from "../services/authService.js";
import { authProvider, type AuthCookies } from "../services/authProvider.js";
import { pseudonymize } from "../services/auditService.js";
import { cookieOptions } from "../services/sessionService.js";
import { adoptSessionSchema, confirmEmailSchema, forgotPasswordSchema, loginSchema, passwordChangeSchema, registerSchema, resendConfirmationSchema, resetPasswordSchema } from "../core/authSchemas.js";

const metadata = (req: Request) => ({ ip: pseudonymize(req.ip || req.socket.remoteAddress || "unknown"), userAgent: req.get("user-agent") });
const setCookies = (res: Response, cookies: AuthCookies) => {
  for (const [name, value] of Object.entries(cookies)) res.cookie(name, value, cookieOptions());
};
const clearCookies = (res: Response) => {
  for (const name of authProvider().cookieNames) res.clearCookie(name, { ...cookieOptions(), maxAge: undefined });
};
const CONFIRMATION_MESSAGE = "Enviamos um link de confirmação para o seu e-mail. Abra-o para ativar a conta.";
const RESET_MESSAGE = "Se existir uma conta com esse e-mail, enviaremos instruções.";

export async function registerAccount(req: Request, res: Response) {
  const result = await authProvider().register(registerSchema.parse(req.body), metadata(req));
  if ("confirmationRequired" in result) {
    res.status(202).json({ data: { confirmationRequired: true, message: CONFIRMATION_MESSAGE } });
    return;
  }
  setCookies(res, result.cookies);
  res.status(201).json({ data: result.identity });
}
export async function loginAccount(req: Request, res: Response) {
  const result = await authProvider().login(loginSchema.parse(req.body), metadata(req));
  setCookies(res, result.cookies);
  res.json({ data: result.identity });
}
export async function confirmEmail(req: Request, res: Response) {
  const { tokenHash, type } = confirmEmailSchema.parse(req.body);
  const result = await authProvider().confirmEmail(tokenHash, type);
  setCookies(res, result.cookies);
  res.json({ data: result.identity });
}
export async function adoptSession(req: Request, res: Response) {
  const { accessToken, refreshToken } = adoptSessionSchema.parse(req.body);
  const result = await authProvider().adoptSession(accessToken, refreshToken);
  setCookies(res, result.cookies);
  res.json({ data: result.identity });
}
export async function resendConfirmation(req: Request, res: Response) {
  const { email } = resendConfirmationSchema.parse(req.body);
  await authProvider().resendConfirmation(email);
  res.json({ data: { message: CONFIRMATION_MESSAGE } });
}
export async function me(req: Request, res: Response) { res.json({ data: await safeIdentity(req.auth!.user.id, true) }); }
export async function logoutAccount(req: Request, res: Response) {
  await authProvider().logout(req.auth!);
  clearCookies(res);
  res.status(204).send();
}
export async function changeAccountPassword(req: Request, res: Response) {
  const value = passwordChangeSchema.parse(req.body);
  const cookies = await authProvider().changePassword(req.auth!, value.currentPassword, value.newPassword, metadata(req));
  if (cookies) setCookies(res, cookies);
  res.status(204).send();
}
export async function requestPasswordReset(req: Request, res: Response) {
  const { email } = forgotPasswordSchema.parse(req.body);
  const token = await authProvider().forgotPassword(email);
  res.json({ data: { message: RESET_MESSAGE, ...(process.env.NODE_ENV === "test" && token ? { developmentResetToken: token } : {}) } });
}
export async function completePasswordReset(req: Request, res: Response) {
  const value = resetPasswordSchema.parse(req.body);
  if (value.accessToken) await authProvider().resetPasswordWithRecoverySession(value.accessToken, value.newPassword);
  else await authProvider().resetPassword(value.token!, value.newPassword);
  res.status(204).send();
}
export async function listSessions(req: Request, res: Response) {
  res.json({ data: await authProvider().listSessions(req.auth!) });
}
export async function revokeOtherSessions(req: Request, res: Response) {
  await authProvider().revokeOtherSessions(req.auth!);
  res.status(204).send();
}
