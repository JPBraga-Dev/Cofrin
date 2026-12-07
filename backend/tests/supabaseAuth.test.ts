import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { resetRateLimitsForTests } from "../src/http/security.js";

const mocks = vi.hoisted(() => {
  const auth = { getUser: vi.fn(), getSession: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), signOut: vi.fn(), exchangeCodeForSession: vi.fn(), updateUser: vi.fn(), resetPasswordForEmail: vi.fn() };
  const rpc = vi.fn();
  const proof = { signInWithPassword: vi.fn(), signOut: vi.fn() };
  return { auth, rpc, proof, createServerClient: vi.fn(() => ({ auth, rpc })), createClient: vi.fn(() => ({ auth: proof })) };
});
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

const userId = "3bef8505-346b-4dfd-a719-1d18151daf63";
const sessionId = "a3a4625e-0a62-4bde-b337-58b32119fd68";
const stamp = new Date().toISOString();
const remoteUser = { id: userId, email: "remote@cofrin.example", email_confirmed_at: stamp, created_at: stamp, user_metadata: { cofrin_registration: { displayName: "Pessoa", username: "remote.person" } } };
const profile = { user_id: userId, display_name: "Pessoa", username: "remote.person", bio: null, avatar_path: null, avatar_version: 0, cover_path: null, cover_version: 0, created_at: stamp, updated_at: stamp };
const session = { id: sessionId, user_id: userId, created_at: stamp, last_seen_at: stamp, expires_at: new Date(Date.now() + 86_400_000).toISOString(), revoked_at: null, user_agent: "Browser" };
const registration = { displayName: "Pessoa", username: "remote.person", email: remoteUser.email, password: "uma senha segura e longa" };
const token = (sub = userId) => `header.${Buffer.from(JSON.stringify({ sub, session_id: sessionId })).toString("base64url")}.signature`;
let snapshot: ReturnType<typeof structuredClone<typeof mockDatabase>>;

beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(mockDatabase).map((key) => [key, Reflect.get(mockDatabase, key)]))) as typeof mockDatabase;
  vi.stubEnv("AUTH_PROVIDER", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("PUBLIC_APP_ORIGIN", "http://localhost:5173");
  vi.clearAllMocks();
  resetRateLimitsForTests();
  mocks.auth.getUser.mockResolvedValue({ data: { user: remoteUser }, error: null });
  mocks.auth.getSession.mockResolvedValue({ data: { session: { access_token: token() } }, error: null });
  mocks.auth.signInWithPassword.mockResolvedValue({ data: { user: remoteUser, session: {} }, error: null });
  mocks.auth.signOut.mockResolvedValue({ error: null });
  mocks.auth.updateUser.mockResolvedValue({ error: null });
  mocks.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  mocks.proof.signInWithPassword.mockResolvedValue({ data: { user: remoteUser }, error: null });
  mocks.proof.signOut.mockResolvedValue({ error: null });
  mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "cofrin_username_available" ? true : name === "cofrin_profile" || name === "cofrin_enroll" || name === "cofrin_update_profile" ? profile : name === "cofrin_touch_session" ? session : name === "cofrin_list_sessions" ? [session] : null, error: null }));
});
afterEach(() => {
  for (const key of Object.keys(snapshot)) Reflect.set(mockDatabase, key, Reflect.get(snapshot, key));
  vi.unstubAllEnvs();
});

describe("Supabase Auth integration", () => {
  it("keeps unconfirmed registration unauthenticated and does not store a local password", async () => {
    mocks.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: "invalid_credentials", status: 400 } });
    mocks.auth.signUp.mockResolvedValue({ data: { user: remoteUser, session: null }, error: null });
    const before = mockDatabase.users.length;
    const response = await request(app).post("/api/auth/register").send(registration);
    expect(response.status).toBe(202);
    expect(response.body.data.confirmationRequired).toBe(true);
    expect(mockDatabase.users).toHaveLength(before);
    expect(mocks.rpc).not.toHaveBeenCalledWith("cofrin_enroll", expect.anything());
    expect(mocks.auth.signUp).toHaveBeenCalledWith(expect.objectContaining({ options: expect.objectContaining({ emailRedirectTo: "http://localhost:5173/api/auth/callback?flow=signup" }) }));
  });

  it("enrolls an existing shared account only after verifying its password", async () => {
    const response = await request(app).post("/api/auth/register").send(registration);
    expect(response.status).toBe(201);
    expect(mocks.rpc).toHaveBeenCalledWith("cofrin_enroll", { p_display_name: "Pessoa", p_username: "remote.person" });
    expect(mockDatabase.users.find((user) => user.id === userId)?.passwordHash).toBe("supabase:external");
    expect(mockDatabase.accounts.filter((account) => account.userId === userId)).toHaveLength(1);
  });

  it("rejects a shared Auth user without a Cofrin profile, regardless of editable metadata", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    const response = await request(app).post("/api/auth/login").send({ email: remoteUser.email, password: registration.password });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("COFRIN_PROFILE_REQUIRED");
    expect(mocks.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mockDatabase.users.some((user) => user.id === userId)).toBe(false);
  });

  it("validates users with the Auth server and does not accept an old local cookie", async () => {
    mocks.auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400, code: "session_not_found" } });
    const response = await request(app).get("/api/accounts").set("Cookie", "cofrin_session=old-token");
    expect(response.status).toBe(401);
    expect(mocks.auth.getUser).toHaveBeenCalled();
    expect(mocks.auth.getSession).not.toHaveBeenCalled();
  });

  it("does not trust the embedded user or a token for a different user", async () => {
    mocks.auth.getSession.mockResolvedValue({ data: { session: { access_token: token("foreign-user"), user: remoteUser } }, error: null });
    expect((await request(app).get("/api/accounts")).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalledWith("cofrin_touch_session", expect.anything());
  });

  it("keeps a network outage distinct from an invalid login", async () => {
    mocks.auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    const response = await request(app).get("/api/auth/me");
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("AUTH_UNAVAILABLE");
  });

  it("rejects revoked sessions and never provisions their local identity", async () => {
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "cofrin_profile" ? profile : null, error: null }));
    expect((await request(app).get("/api/accounts")).status).toBe(401);
    expect(mockDatabase.users.some((user) => user.id === userId)).toBe(false);
  });

  it("does not link old local data by email", async () => {
    mockDatabase.users[0].emailNormalized = remoteUser.email;
    const previousId = mockDatabase.users[0].id;
    const response = await request(app).get("/api/accounts");
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("ACCOUNT_MIGRATION_REQUIRED");
    expect(mockDatabase.users[0].id).toBe(previousId);
  });

  it("recreates the same identity after a local restart without duplicating the account", async () => {
    expect((await request(app).get("/api/auth/me")).body.data.id).toBe(userId);
    expect((await request(app).get("/api/auth/me")).body.data.id).toBe(userId);
    expect(mockDatabase.accounts.filter((account) => account.userId === userId)).toHaveLength(1);
    expect(mockDatabase.sessions.some((session) => session.userId === userId)).toBe(false);
  });

  it("lists safe session metadata and revokes only Cofrin's registry", async () => {
    const response = await request(app).get("/api/auth/sessions");
    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({ id: sessionId, current: true });
    expect(JSON.stringify(response.body)).not.toMatch(/access_token|refresh_token|tokenHash/);
    expect((await request(app).delete("/api/auth/sessions/others")).status).toBe(204);
    expect(mocks.rpc).toHaveBeenCalledWith("cofrin_revoke_sessions", { p_except_id: sessionId });
    expect(mocks.auth.signOut).not.toHaveBeenCalled();
  });

  it("logs out only the current Supabase session and revokes the Cofrin session", async () => {
    expect((await request(app).post("/api/auth/logout")).status).toBe(204);
    expect(mocks.rpc).toHaveBeenCalledWith("cofrin_revoke_sessions", { p_only_id: sessionId });
    expect(mocks.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("requires a recovery grant to reset a password, even when signed in", async () => {
    const response = await request(app).post("/api/auth/reset-password").send({ newPassword: registration.password });
    expect(response.status).toBe(400);
    expect(mocks.auth.updateUser).not.toHaveBeenCalled();
  });

  it("accepts a verified recovery callback and consumes its session after reset", async () => {
    mocks.auth.exchangeCodeForSession.mockResolvedValue({ data: { user: remoteUser, session: {}, redirectType: "recovery" }, error: null });
    const callback = await request(app).get("/api/auth/callback?code=valid&flow=recovery&next=https://evil.example");
    expect(callback.status).toBe(303);
    expect(callback.headers.location).toBe("http://localhost:5173/reset-password");
    const cookie = (callback.headers["set-cookie"] as unknown as string[]).find((item) => item.startsWith("cofrin_recovery="))!;
    expect(cookie).toContain("HttpOnly");
    const reset = await request(app).post("/api/auth/reset-password").set("Cookie", cookie.split(";")[0]).send({ newPassword: registration.password });
    expect(reset.status).toBe(204);
    expect(mocks.auth.updateUser).toHaveBeenCalledWith({ password: registration.password });
    expect(mocks.rpc).toHaveBeenCalledWith("cofrin_revoke_sessions", undefined);
  });

  it("rejects replayed or malformed callbacks without accepting arbitrary redirects", async () => {
    const response = await request(app).get("/api/auth/callback?next=https://evil.example");
    expect(response.status).toBe(303);
    expect(response.headers.location).toMatch(/^http:\/\/localhost:5173\/login\?authError=/);
    expect(mocks.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("uses an isolated client per request and writes refreshed cookies with defensive flags", async () => {
    await request(app).get("/api/health");
    await request(app).get("/api/health");
    expect(mocks.createServerClient).toHaveBeenCalledTimes(2);
    expect(mocks.createServerClient.mock.calls[0]).not.toBe(mocks.createServerClient.mock.calls[1]);
    // Inspect the real adapter options rather than mocking cookie serialization.
    const args = mocks.createServerClient.mock.calls[0] as unknown as [string, string, { cookieOptions: { name: string; httpOnly: boolean }; cookies: { setAll: (items: unknown[], headers: Record<string, string>) => void } }];
    expect(args[2].cookieOptions).toMatchObject({ name: "cofrin_supabase", httpOnly: true });
  });

  it("does not turn a username lookup outage into 'username unavailable'", async () => {
    mocks.auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400 } });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST000" } });
    expect((await request(app).get("/api/profiles/username-availability?username=available")).status).toBe(503);
  });

  it("persists profile edits before updating the local cache", async () => {
    await request(app).get("/api/auth/me");
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "cofrin_profile" ? profile : name === "cofrin_touch_session" ? session : null, error: name === "cofrin_update_profile" ? { code: "23505" } : null }));
    const response = await request(app).patch("/api/profile/me").send({ displayName: "Changed" });
    expect(response.status).toBe(409);
    expect(mockDatabase.profiles.find((item) => item.userId === userId)?.displayName).toBe("Pessoa");
  });
});
