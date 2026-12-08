import { createHash, randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { resetRateLimitsForTests } from "../src/http/security.js";

// Exercise the installed SDK, SSR cookies and PKCE against a deterministic Auth server.
// No SDK mocks, no real messages, no credentials sent to an external service.
const project = "https://email-flow-test.supabase.co";
const email = "confirmed@example.invalid";
const password = "uma senha longa segura";
const id = "e40cfc78-7294-4aef-813b-26a648b8d1a3";
const stamp = new Date().toISOString();
let snapshot: typeof mockDatabase;
let currentPassword: string;
let confirmed: boolean;
let exists: boolean;
let profile: Record<string, unknown> | null;
let challenge: string | null;
let consumed: boolean;
let redirect: string;
let rejectMail: boolean;
const sessions = new Map<string, { id: string; user_id: string; created_at: string; expires_at: string; last_seen_at: string; revoked_at: string | null; user_agent: string | null }>();
const validTokens = new Map<string, string>();

const remoteUser = () => ({ id, aud: "authenticated", role: "authenticated", email, created_at: stamp, updated_at: stamp,
  email_confirmed_at: confirmed ? stamp : null, app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { cofrin_registration: { displayName: "Pessoa teste", username: "email.flow" } }, identities: [] });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" } });
function signedIn() {
  const sessionId = randomUUID();
  const token = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: id, session_id: sessionId, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })).toString("base64url")}.test-signature`;
  validTokens.set(token, sessionId);
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: randomUUID(), user: remoteUser() };
}

beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(mockDatabase).map((key) => [key, Reflect.get(mockDatabase, key)]))) as typeof mockDatabase;
  vi.stubEnv("AUTH_PROVIDER", "supabase"); vi.stubEnv("SUPABASE_URL", project); vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("PUBLIC_APP_ORIGIN", "http://localhost:5173");
  resetRateLimitsForTests();
  currentPassword = password; confirmed = false; exists = false; profile = null; challenge = null; consumed = false; redirect = ""; rejectMail = false;
  sessions.clear(); validTokens.clear();
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== project) throw new Error("Unexpected external request");
    const body = JSON.parse(String(init?.body ?? "{}"));
    const headers = new Headers(init?.headers);
    const bearer = headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const sessionId = validTokens.get(bearer);
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      if (!exists || body.password !== currentPassword) return json({ code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
      if (!confirmed) return json({ code: "email_not_confirmed", msg: "Email not confirmed" }, 400);
      return json(signedIn());
    }
    if (url.pathname === "/auth/v1/signup") {
      if (rejectMail) return json({ code: "email_address_not_authorized", msg: "Email address not authorized" }, 403);
      exists = true; challenge = body.code_challenge; consumed = false; redirect = url.searchParams.get("redirect_to") ?? "";
      return json(remoteUser());
    }
    if (url.pathname === "/auth/v1/recover") {
      challenge = body.code_challenge; consumed = false; redirect = url.searchParams.get("redirect_to") ?? "";
      return json({});
    }
    if (url.pathname === "/auth/v1/resend") return json({});
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      if (consumed || !challenge || createHash("sha256").update(body.code_verifier).digest("base64url") !== challenge)
        return json({ code: "bad_code_verifier", msg: "Invalid code verifier" }, 400);
      consumed = true; confirmed = true; return json(signedIn());
    }
    if (url.pathname === "/auth/v1/user") {
      if (!sessionId) return json({ code: "session_not_found", msg: "No session" }, 401);
      if (init?.method === "PUT") { currentPassword = body.password; return json(remoteUser()); }
      return json(remoteUser());
    }
    if (url.pathname === "/auth/v1/logout") { validTokens.delete(bearer); return new Response(null, { status: 204 }); }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const rpc = url.pathname.split("/").at(-1);
      if (rpc === "cofrin_username_available") return json(profile?.username !== body.p_username);
      if (!sessionId) return json({ code: "42501", message: "Unauthenticated" }, 401);
      if (rpc === "cofrin_profile") return json(profile);
      if (rpc === "cofrin_enroll") {
        profile ??= { user_id: id, display_name: body.p_display_name, username: body.p_username, bio: null,
          avatar_path: null, avatar_version: 0, cover_path: null, cover_version: 0, created_at: stamp, updated_at: stamp };
        return json(profile);
      }
      if (rpc === "cofrin_touch_session") {
        let session = sessions.get(sessionId);
        if (session?.revoked_at) return json(null);
        session ??= { id: sessionId, user_id: id, created_at: stamp, expires_at: new Date(Date.now() + 604800000).toISOString(), last_seen_at: stamp, revoked_at: null, user_agent: null };
        sessions.set(sessionId, session); return json(session);
      }
      if (rpc === "cofrin_revoke_sessions") {
        for (const item of sessions.values()) if ((!body.p_only_id || item.id === body.p_only_id) && item.id !== body.p_except_id) item.revoked_at = stamp;
        return json(null);
      }
      if (rpc === "cofrin_list_sessions") return json([...sessions.values()].filter((item) => !item.revoked_at));
    }
    throw new Error(`Unhandled fake Supabase route: ${url.pathname}`);
  });
});
afterEach(() => {
  for (const key of Object.keys(snapshot)) Reflect.set(mockDatabase, key, Reflect.get(snapshot, key));
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("confirmation and recovery with real Supabase SDK", () => {
  it("confirms signup through PKCE and establishes an HttpOnly authenticated session", async () => {
    const agent = request.agent(app);
    const signup = await agent.post("/api/auth/register").send({ email, password, displayName: "Pessoa teste", username: "email.flow" });
    expect(signup.status).toBe(202);
    expect(redirect).toBe("http://localhost:5173/api/auth/callback?flow=signup");
    expect(signup.headers["set-cookie"]).toEqual(expect.arrayContaining([expect.stringContaining("HttpOnly")]));
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    const callback = await agent.get("/api/auth/callback?flow=signup&code=confirmation-code");
    expect(callback.status).toBe(303);
    expect(callback.headers.location).toBe("http://localhost:5173/dashboard");
    expect((await agent.get("/api/auth/me")).body.data).toMatchObject({ id, email, username: "email.flow" });
    expect(JSON.stringify(callback.body)).not.toMatch(/access_token|refresh_token/);
  });

  it("recovers a forgotten password, rejects replay and accepts only the new password", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/register").send({ email, password, displayName: "Pessoa teste", username: "email.flow" });
    await agent.get("/api/auth/callback?flow=signup&code=confirmation-code");
    await agent.post("/api/auth/logout"); resetRateLimitsForTests();
    const forgot = await agent.post("/api/auth/forgot-password").send({ email });
    expect(forgot.status).toBe(200);
    expect(redirect).toBe("http://localhost:5173/api/auth/callback?flow=recovery");
    const callback = await agent.get("/api/auth/callback?flow=recovery&code=recovery-code");
    expect(callback.headers.location).toBe("http://localhost:5173/reset-password");
    const newPassword = "uma nova senha longa segura";
    const reset = await agent.post("/api/auth/reset-password").send({ newPassword });
    expect(reset.status).toBe(204);
    expect((await agent.post("/api/auth/reset-password").send({ newPassword: "outra senha segura" })).status).toBe(401);
    resetRateLimitsForTests();
    expect((await agent.post("/api/auth/login").send({ email, password })).status).toBe(401);
    expect((await agent.post("/api/auth/login").send({ email, password: newPassword })).status).toBe(200);
  });

  it("rejects confirmation in a browser without the PKCE cookie", async () => {
    await request.agent(app).post("/api/auth/register").send({ email, password, displayName: "Pessoa teste", username: "email.flow" });
    const callback = await request(app).get("/api/auth/callback?flow=signup&code=confirmation-code");
    expect(callback.headers.location).toMatch(/\/login\?authError=/);
    expect(profile).toBeNull();
  });

  it("reports the actual restriction when Supabase refuses a non-team email", async () => {
    rejectMail = true;
    const signup = await request(app).post("/api/auth/register").send({ email, password, displayName: "Pessoa teste", username: "email.flow" });
    expect(signup.status).toBe(503);
    expect(signup.body.error.code).toBe("EMAIL_DELIVERY_RESTRICTED");
  });
});
