import { randomUUID } from "node:crypto";
import request from "supertest";
import { AuthApiError, AuthRetryableFetchError, type Session, type User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { resetRateLimitsForTests } from "../src/http/security.js";
import { setAuthProviderForTests } from "../src/services/authProvider.js";
import { ACCESS_COOKIE, createSupabaseAuthProvider, REFRESH_COOKIE, type SupabaseAuthClients } from "../src/services/supabaseAuthProvider.js";

/** In-memory stand-in for Supabase Auth with "Confirm email" enabled, mirroring its documented behaviour. */
class FakeSupabase {
  users = new Map<string, { user: User; password: string }>();
  sessions = new Map<string, { userId: string; sessionId: string; refresh: string }>();
  otps = new Map<string, { email: string; type: "email" | "recovery" }>();
  outbox: { email: string; type: string; tokenHash: string }[] = [];
  accessTtlSeconds = 3600;
  offline = false;

  private apiError(message: string, status: number, code: string) { return new AuthApiError(message, status, code); }
  private byEmail(email: string) { return [...this.users.values()].find((entry) => entry.user.email === email); }
  private mail(email: string, type: "email" | "recovery") {
    const tokenHash = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
    this.otps.set(tokenHash, { email, type });
    this.outbox.push({ email, type, tokenHash });
  }
  private open(user: User, method = "password"): Session {
    const sessionId = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const claims = { session_id: sessionId, sub: user.id, exp: now + this.accessTtlSeconds, amr: [{ method, timestamp: now }] };
    const access = `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${randomUUID()}`;
    const refresh = randomUUID();
    this.sessions.set(access, { userId: user.id, sessionId, refresh });
    return { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: 3600, user } as Session;
  }
  expire(access: string) { this.sessions.delete(access); }
  /** What Supabase's default e-mail link does: verify on its side, then redirect with a session in the URL hash. */
  followDefaultLink(type: "email" | "recovery") {
    const mail = this.lastMail(type);
    const otp = this.otps.get(mail.tokenHash);
    if (!otp) throw new Error("link already used");
    this.otps.delete(mail.tokenHash);
    const entry = this.byEmail(otp.email)!;
    if (type === "email") entry.user = { ...entry.user, email_confirmed_at: new Date().toISOString() } as User;
    this.users.set(entry.user.id, entry);
    return this.open(entry.user, "otp"); // the real service labels both confirmation and recovery links "otp"
  }
  lastMail(type: string) { return this.outbox.filter((item) => item.type === type).at(-1)!; }

  clients(): SupabaseAuthClients {
    const offline = () => this.offline ? { data: { user: null, session: null }, error: new AuthRetryableFetchError("fetch failed", 0) } : undefined;
    const publicAuth = {
      signUp: async ({ email, password, options }: { email: string; password: string; options?: { data?: object } }) => {
        const existing = this.byEmail(email);
        if (existing?.user.email_confirmed_at)
          return { data: { user: { ...existing.user, id: randomUUID(), identities: [] }, session: null }, error: null };
        const user = existing?.user ?? { id: randomUUID(), email, user_metadata: options?.data ?? {}, identities: [{}], created_at: new Date().toISOString() } as unknown as User;
        this.users.set(user.id, { user, password });
        this.mail(email, "email");
        return { data: { user, session: null }, error: null };
      },
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        const entry = this.byEmail(email);
        if (!entry || entry.password !== password) return { data: { user: null, session: null }, error: this.apiError("Invalid login credentials", 400, "invalid_credentials") };
        if (!entry.user.email_confirmed_at) return { data: { user: null, session: null }, error: this.apiError("Email not confirmed", 400, "email_not_confirmed") };
        const session = this.open(entry.user);
        return { data: { user: entry.user, session }, error: null };
      },
      getUser: async (jwt: string) => {
        const down = offline(); if (down) return down;
        const session = this.sessions.get(jwt);
        if (!session) return { data: { user: null }, error: this.apiError("invalid JWT", 403, "bad_jwt") };
        return { data: { user: this.users.get(session.userId)!.user }, error: null };
      },
      refreshSession: async ({ refresh_token }: { refresh_token: string }) => {
        const found = [...this.sessions.entries()].find(([, value]) => value.refresh === refresh_token);
        const stale = this.refreshOnly.get(refresh_token);
        const userId = found?.[1].userId ?? stale;
        if (!userId) return { data: { user: null, session: null }, error: this.apiError("Invalid Refresh Token", 400, "refresh_token_not_found") };
        if (found) this.sessions.delete(found[0]);
        this.refreshOnly.delete(refresh_token);
        const user = this.users.get(userId)!.user;
        return { data: { user, session: this.open(user) }, error: null };
      },
      verifyOtp: async ({ token_hash, type }: { token_hash: string; type: string }) => {
        const otp = this.otps.get(token_hash);
        const expected = type === "signup" ? "email" : type;
        if (!otp || otp.type !== expected) return { data: { user: null, session: null }, error: this.apiError("Token has expired or is invalid", 403, "otp_expired") };
        this.otps.delete(token_hash);
        const entry = this.byEmail(otp.email)!;
        if (otp.type === "email") entry.user = { ...entry.user, email_confirmed_at: new Date().toISOString() } as User;
        this.users.set(entry.user.id, entry);
        return { data: { user: entry.user, session: this.open(entry.user) }, error: null };
      },
      resetPasswordForEmail: async (email: string) => {
        if (this.byEmail(email)) this.mail(email, "recovery");
        return { data: {}, error: null };
      },
      resend: async ({ email }: { email: string }) => {
        if (this.byEmail(email) && !this.byEmail(email)!.user.email_confirmed_at) this.mail(email, "email");
        return { data: { user: null, session: null }, error: null };
      },
    };
    const admin = {
      signOut: async (jwt: string, scope: "local" | "others" | "global" = "global") => {
        const current = this.sessions.get(jwt);
        if (!current) return { data: null, error: null };
        for (const [access, value] of [...this.sessions.entries()]) {
          if (value.userId !== current.userId) continue;
          if (scope === "local" && access !== jwt) continue;
          if (scope === "others" && access === jwt) continue;
          this.sessions.delete(access);
        }
        return { data: null, error: null };
      },
      updateUserById: async (id: string, attributes: { password?: string }) => {
        const entry = this.users.get(id)!;
        if (attributes.password) entry.password = attributes.password;
        return { data: { user: entry.user }, error: null };
      },
    };
    return { publicAuth: () => publicAuth, admin } as unknown as SupabaseAuthClients;
  }
  /** Refresh tokens whose access token already expired. */
  refreshOnly = new Map<string, string>();
  expireAccessKeepRefresh(access: string) {
    const session = this.sessions.get(access)!;
    this.sessions.delete(access);
    this.refreshOnly.set(session.refresh, session.userId);
  }
}

const tables = ["users", "profiles", "accounts", "auditLogs"] as const;
let snapshot: Record<(typeof tables)[number], unknown[]>;
let supabase: FakeSupabase;

beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(tables.map((table) => [table, mockDatabase[table]]))) as typeof snapshot;
  supabase = new FakeSupabase();
  setAuthProviderForTests(createSupabaseAuthProvider(supabase.clients()));
  resetRateLimitsForTests();
});
afterEach(() => {
  for (const table of tables) (mockDatabase[table] as unknown[]).splice(0, mockDatabase[table].length, ...structuredClone(snapshot[table]));
  setAuthProviderForTests(undefined);
});

const person = { displayName: "Maria Teste", username: "maria.teste", email: "maria@example.com", password: "uma frase senha segura" };
const cookieValue = (response: request.Response, name: string) =>
  ((response.headers["set-cookie"] as unknown as string[] | undefined) ?? []).find((cookie) => cookie.startsWith(`${name}=`))?.split(";")[0].slice(name.length + 1);

async function confirmedAgent() {
  await request(app).post("/api/auth/register").send(person);
  const agent = request.agent(app);
  const confirmed = await agent.post("/api/auth/confirm").send({ tokenHash: supabase.lastMail("email").tokenHash, type: "email" });
  expect(confirmed.status).toBe(200);
  return { agent, access: cookieValue(confirmed, ACCESS_COOKIE)! };
}

describe("Supabase Auth provider", () => {
  it("requires e-mail confirmation, then signs in with the profile chosen at registration", async () => {
    const registered = await request(app).post("/api/auth/register").send(person);
    expect(registered.status).toBe(202);
    expect(registered.body.data.confirmationRequired).toBe(true);
    expect(registered.headers["set-cookie"]).toBeUndefined();

    const early = await request(app).post("/api/auth/login").send({ email: person.email, password: person.password });
    expect(early.status).toBe(403); expect(early.body.error.code).toBe("EMAIL_NOT_CONFIRMED");

    const agent = request.agent(app);
    const confirmed = await agent.post("/api/auth/confirm").send({ tokenHash: supabase.lastMail("email").tokenHash, type: "email" });
    expect(confirmed.status).toBe(200);
    expect(cookieValue(confirmed, ACCESS_COOKIE)).toBeTruthy(); expect(cookieValue(confirmed, REFRESH_COOKIE)).toBeTruthy();
    expect((confirmed.headers["set-cookie"] as unknown as string[]).every((cookie) => /HttpOnly/i.test(cookie))).toBe(true);

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({ displayName: "Maria Teste", username: "maria.teste", email: "maria@example.com" });
    expect(mockDatabase.accounts.filter((account) => account.userId === me.body.data.id)).toHaveLength(1);

    expect((await agent.post("/api/auth/confirm").send({ tokenHash: supabase.lastMail("email").tokenHash, type: "email" })).body.error.code).toBe("CONFIRMATION_INVALID");
  });

  it("answers a repeated registration exactly like a new one", async () => {
    await confirmedAgent();
    const profilesBefore = mockDatabase.profiles.length;
    const again = await request(app).post("/api/auth/register").send({ ...person, username: "outra.maria" });
    const fresh = await request(app).post("/api/auth/register").send({ ...person, email: "nova@example.com", username: "nova.pessoa" });
    expect(again.status).toBe(fresh.status); expect(again.body).toEqual(fresh.body);
    expect(mockDatabase.profiles.length).toBe(profilesBefore + 1);
    expect(mockDatabase.profiles.some((profile) => profile.username === "outra.maria")).toBe(false);
  });

  it("logs in, refreshes an expired access token and logs out", async () => {
    await confirmedAgent();
    expect((await request(app).post("/api/auth/login").send({ email: person.email, password: "senha errada demais" })).body.error.code).toBe("AUTH_INVALID_CREDENTIALS");
    const agent = request.agent(app);
    supabase.accessTtlSeconds = 0; // this login's access token is already at its expiry
    const login = await agent.post("/api/auth/login").send({ email: "Maria@Example.com ", password: person.password });
    supabase.accessTtlSeconds = 3600;
    expect(login.status).toBe(200);

    supabase.expireAccessKeepRefresh(cookieValue(login, ACCESS_COOKIE)!);
    const refreshed = await agent.get("/api/auth/me");
    expect(refreshed.status).toBe(200);
    expect(cookieValue(refreshed, ACCESS_COOKIE)).toBeTruthy();
    expect(cookieValue(refreshed, ACCESS_COOKIE)).not.toBe(cookieValue(login, ACCESS_COOKIE));

    expect((await agent.post("/api/auth/logout")).status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("resets the password from the e-mailed link and ends every session", async () => {
    const { agent } = await confirmedAgent();
    const known = await request(app).post("/api/auth/forgot-password").send({ email: person.email });
    const unknown = await request(app).post("/api/auth/forgot-password").send({ email: "ninguem@example.com" });
    expect(known.status).toBe(200); expect(known.body).toEqual(unknown.body);

    const reset = await request(app).post("/api/auth/reset-password").send({ token: supabase.lastMail("recovery").tokenHash, newPassword: "nova frase senha segura" });
    expect(reset.status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: person.email, password: person.password })).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: person.email, password: "nova frase senha segura" })).status).toBe(200);
    expect((await request(app).post("/api/auth/reset-password").send({ token: supabase.lastMail("recovery").tokenHash, newPassword: "outra frase segura" })).status).toBe(400);
  });

  it("changes the password, keeping this session and ending the others", async () => {
    const { agent } = await confirmedAgent();
    const other = request.agent(app);
    await other.post("/api/auth/login").send({ email: person.email, password: person.password });
    expect((await other.get("/api/auth/me")).status).toBe(200);

    const wrong = await agent.post("/api/auth/change-password").send({ currentPassword: "não é essa senha", newPassword: "senha trocada segura" });
    expect(wrong.status).toBe(401); expect(wrong.body.error.code).toBe("CURRENT_PASSWORD_INVALID");
    expect((await agent.post("/api/auth/change-password").send({ currentPassword: person.password, newPassword: "senha trocada segura" })).status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(200);
    expect((await other.get("/api/auth/me")).status).toBe(401);
  });

  it("rebuilds the local profile when temporary data was wiped", async () => {
    const { agent } = await confirmedAgent();
    const id = (await agent.get("/api/auth/me")).body.data.id as string;
    for (const table of ["users", "profiles", "accounts"] as const) {
      const list = mockDatabase[table] as { id?: string; userId?: string }[];
      for (let index = list.length - 1; index >= 0; index -= 1) if (list[index].userId === id || list[index].id === id) list.splice(index, 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200); expect(me.body.data.username).toBe("maria.teste");
  });

  it("accepts Supabase's default confirmation link, which returns a session in the URL", async () => {
    await request(app).post("/api/auth/register").send(person);
    const session = supabase.followDefaultLink("email");
    const agent = request.agent(app);
    const adopted = await agent.post("/api/auth/session").send({ accessToken: session.access_token, refreshToken: session.refresh_token });
    expect(adopted.status).toBe(200);
    expect(cookieValue(adopted, ACCESS_COOKIE)).toBe(session.access_token);
    expect((await agent.get("/api/auth/me")).body.data.username).toBe("maria.teste");
    expect((await request(app).post("/api/auth/session").send({ accessToken: "h.e30.invalido-mas-longo", refreshToken: "x" })).status).toBe(400);
  });

  it("resets the password with the default recovery link, but never with an ordinary session", async () => {
    const { agent } = await confirmedAgent();
    const login = await request(app).post("/api/auth/login").send({ email: person.email, password: person.password });
    const ordinary = cookieValue(login, ACCESS_COOKIE)!;
    const hijack = await request(app).post("/api/auth/reset-password").send({ accessToken: ordinary, newPassword: "senha do invasor segura" });
    expect(hijack.status).toBe(400); expect(hijack.body.error.code).toBe("RESET_TOKEN_INVALID");
    expect((await request(app).post("/api/auth/login").send({ email: person.email, password: person.password })).status).toBe(200);

    await request(app).post("/api/auth/forgot-password").send({ email: person.email });
    const recovery = supabase.followDefaultLink("recovery");
    const reset = await request(app).post("/api/auth/reset-password").send({ accessToken: recovery.access_token, newPassword: "nova frase senha segura" });
    expect(reset.status).toBe(204);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await request(app).post("/api/auth/login").send({ email: person.email, password: "nova frase senha segura" })).status).toBe(200);
    expect((await request(app).post("/api/auth/reset-password").send({ token: "a".repeat(56), accessToken: recovery.access_token, newPassword: "outra frase segura" })).status).toBe(400);
  });

  it("reports an unreachable Supabase as unavailable instead of logging the user out", async () => {
    const { agent } = await confirmedAgent();
    supabase.offline = true;
    setAuthProviderForTests(createSupabaseAuthProvider(supabase.clients()));
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(503); expect(me.body.error.code).toBe("AUTH_UNAVAILABLE");
    expect(me.headers["set-cookie"]).toBeUndefined();
  });
});
