import { AsyncLocalStorage } from "node:async_hooks";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Request, RequestHandler, Response } from "express";
import { AppError } from "../core/appError.js";

const clientContext = new AsyncLocalStorage<ReturnType<typeof createServerClient>>();
export const usesSupabaseAuth = () => process.env.AUTH_PROVIDER === "supabase";
export const supabaseCookieName = "cofrin_supabase";

export function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || (!key.startsWith("sb_publishable_") && key.split(".").length !== 3))
    throw new Error("Configure SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY para AUTH_PROVIDER=supabase.");
  if (!key.startsWith("sb_publishable_")) {
    let role: unknown;
    try { role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role; } catch { /* Invalid key is rejected below. */ }
    if (role !== "anon") throw new Error("Use somente uma chave publishable ou anon, nunca service_role.");
  }
  if (new URL(url).protocol !== "https:" && !["localhost", "127.0.0.1"].includes(new URL(url).hostname))
    throw new Error("SUPABASE_URL deve usar HTTPS.");
  return { url, key };
}

export function anonymousSupabaseClient() {
  const { url, key } = supabaseConfig();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: boundedFetch } });
}

const boundedFetch: typeof fetch = (input, init) => fetch(input, {
  ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
});

export function createRequestSupabaseClient(req: Request, res: Response) {
  const { url, key } = supabaseConfig();
  const cookies = new Map<string, string>(Object.entries(req.cookies ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  return createServerClient(url, key, {
    global: { fetch: boundedFetch },
    cookieOptions: { name: supabaseCookieName, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" },
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll(items, headers) {
        for (const { name, value, options } of items) {
          cookies.set(name, value);
          res.cookie(name, value, { ...options, maxAge: options.maxAge === undefined ? undefined : options.maxAge * 1000, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
        }
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
      },
    },
  });
}

export function requestSupabase() {
  const client = clientContext.getStore();
  if (!client) throw new Error("Cliente Supabase fora de uma requisição.");
  return client;
}

export const supabaseRequestContext: RequestHandler = (req, res, next) => {
  if (!usesSupabaseAuth()) return next();
  try { clientContext.run(createRequestSupabaseClient(req, res), next); } catch (error) { next(error); }
};

export async function cofrinRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await requestSupabase().rpc(name, args);
  if (error) {
    if (error.code === "23505") throw new AppError(409, "USERNAME_TAKEN", "Esse @ já está em uso.");
    throw new AppError(503, "AUTH_STORAGE_UNAVAILABLE", "Não foi possível acessar os perfis e sessões. Tente novamente.");
  }
  return data as T;
}
