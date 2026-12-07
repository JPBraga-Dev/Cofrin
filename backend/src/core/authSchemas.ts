import { z } from "zod";

const email = z.string({ error: "E-mail inválido." }).trim().max(254).email("E-mail inválido.");
const password = z.string({ error: "Senha inválida." }).min(10, "Use pelo menos 10 caracteres.").max(128, "Use no máximo 128 caracteres.");
const weakPasswords = new Set(["1234567890", "password123", "qwerty12345"]);
const newPassword = password.refine((value) => !weakPasswords.has(value.toLocaleLowerCase("en-US")), "Escolha uma senha menos comum.");

export const registerSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  username: z.string().min(1).max(31),
  email,
  password: newPassword,
});
export const loginSchema = z.object({ email, password: z.string().max(128) });
export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  username: z.string().min(1).max(31).optional(),
  bio: z.string().max(160).optional(),
});
export const usernameCheckSchema = z.object({ username: z.string().min(1).max(31) });
export const passwordChangeSchema = z.object({ currentPassword: z.string().max(128), newPassword });
export const forgotPasswordSchema = z.object({ email });
/** `token`: a link token (local provider, or Supabase token_hash). `accessToken`: the recovery session of Supabase's default e-mail link. */
export const resetPasswordSchema = z.object({ token: z.string().min(40).max(200).optional(), accessToken: z.string().min(20).max(8_192).optional(), newPassword })
  .refine((value) => Boolean(value.token) !== Boolean(value.accessToken), "Este link é inválido ou expirou.");
export const adoptSessionSchema = z.object({ accessToken: z.string().min(20).max(8_192), refreshToken: z.string().min(1).max(1_024) });
export const confirmEmailSchema = z.object({ tokenHash: z.string().min(20).max(200), type: z.enum(["email", "signup"]).default("email") });
export const resendConfirmationSchema = z.object({ email });
export const sessionIdSchema = z.object({ id: z.string().uuid() });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
