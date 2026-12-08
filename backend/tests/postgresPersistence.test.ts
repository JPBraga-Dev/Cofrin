import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { once } from "node:events";
import express from "express";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { database, emptyDatabase } from "../src/data/databaseContext.js";
import { demoDatabase } from "./fixtures/demoSeed.js";
import { encodeDomain, decodeDomain, domainTables } from "../src/infrastructure/domainCodec.js";
import { loadDomain, PostgresDatabase, saveDomain, type DatabaseClient, type DatabasePool } from "../src/infrastructure/postgresDatabase.js";
import { transferAccountToPiggy } from "../src/services/transferService.js";
import { accountBalance } from "../src/services/accountService.js";

const root = resolve(import.meta.dirname, "../..");
const db = new PGlite();
let tail = Promise.resolve();
let releases = 0;
let failCommit = false;
const pool: DatabasePool = {
  async connect() {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((done) => { release = done; });
    await previous;
    let released = false;
    return {
      async query(sql, values) {
        if (failCommit && sql === "commit") { failCommit = false; throw new Error("Injected commit failure"); }
        const result = await db.query(sql, values);
        return { rows: result.rows as Record<string, unknown>[] };
      },
      release() { if (released) throw new Error("Connection released twice"); released = true; releases++; release(); },
    };
  },
  async end() { /* Shared test instance is closed by afterAll. */ },
};

beforeAll(async () => {
  await db.exec(`create schema auth; create table auth.users(id uuid primary key,email text);
    create role anon; create role authenticated; create role service_role;
    grant usage on schema auth to anon,authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function public.rls_auto_enable() returns event_trigger language plpgsql as $$begin end$$;`);
  await db.exec(readFileSync(resolve(root, "supabase/migrations/20261207132701_cofrin_shared_auth.sql"), "utf8"));
  await db.exec(readFileSync(resolve(root, "supabase/migrations/20261208000247_cofrin_relational_3nf.sql"), "utf8"));
  await db.exec(`create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array(regexp_replace($1,'/[^/]+$',''),'/') $$;`);
  await db.exec(readFileSync(resolve(root, "supabase/migrations/20261207182340_cofrin_profile_media.sql"), "utf8"));
}, 30_000);

beforeEach(async () => {
  await db.exec(`truncate ${domainTables.map((table) => `cofrin.${table}`).join(",")},cofrin.profiles,auth.users cascade`);
  failCommit = false;
  for (const profile of demoDatabase.profiles) {
    await db.query("insert into auth.users(id) values($1)", [profile.userId]);
    await db.query("insert into cofrin.profiles(user_id,display_name,username,created_at,updated_at) values($1,$2,$3,$4,$5)", [profile.userId, profile.displayName, profile.username, profile.createdAt, profile.updatedAt]);
  }
});
afterAll(async () => { await tail; await db.close(); });

describe("domain persistence codec", () => {
  it("preserves the complete financial/social state through normalized tables", () => {
    const encoded = encodeDomain(demoDatabase);
    expect(encodeDomain(decodeDomain(encoded, structuredClone(demoDatabase.profiles)))).toEqual(encoded);
    expect(encoded.transactions[0].data).toHaveProperty("amountCents");
    expect(encoded.transactions[0].data).not.toHaveProperty("amount");
    expect(encoded.groups[0].data).not.toHaveProperty("members");
    expect(encoded.group_members.length).toBeGreaterThan(0);
    expect(encoded.messages.length).toBe(demoDatabase.messages.length);
  });

  it("roundtrips every cent between -100 and 100 reais without rounding drift", () => {
    const state = emptyDatabase();
    for (let cents = -10_000; cents <= 10_000; cents++) {
      state.accounts = [{ id: "one", userId: demoDatabase.profiles[0].userId, name: "Conta", type: "CHECKING", initialBalance: cents / 100, createdAt: "2026-12-07", updatedAt: "2026-12-07" }];
      const restored = decodeDomain(encodeDomain(state), []);
      expect(restored.accounts[0].initialBalance).toBe(cents / 100);
    }
  });

  it("rejects duplicate identities and fractional persisted cents", () => {
    const state = structuredClone(demoDatabase);
    state.accounts.push({ ...state.accounts[0] });
    expect(() => encodeDomain(state)).toThrow(/duplicado/);
    const rows = encodeDomain(demoDatabase);
    rows.transactions[0].data.amountCents = 1.5;
    expect(() => decodeDomain(rows, [])).toThrow(/centavos/);
  });
});

describe("PostgreSQL transaction persistence", () => {
  it("uses ordinary typed tables without JSON columns, business triggers, redundant balances or standalone indexes", async () => {
    expect((await db.query("select column_name from information_schema.columns where table_schema='cofrin' and data_type in ('json','jsonb')")).rows).toEqual([]);
    expect((await db.query("select t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='cofrin' and not t.tgisinternal")).rows).toEqual([]);
    expect((await db.query("select i.indexname from pg_indexes i where i.schemaname='cofrin' and not exists(select 1 from pg_constraint c where c.conindid=(quote_ident(i.schemaname)||'.'||quote_ident(i.indexname))::regclass)")).rows).toEqual([]);
    expect((await db.query("select column_name from information_schema.columns where table_schema='cofrin' and column_name in ('current_amount_cents','balance_cents','data','position')")).rows).toEqual([]);
  });

  it("rejects orphan finances at commit and persists preferences without a local cache", async () => {
    const client = await pool.connect();
    try {
      const state = emptyDatabase();
      const owner = demoDatabase.profiles[0].userId;
      state.preferences.push({ id: owner, hidden: true, compact: true });
      await client.query("begin"); await saveDomain(client, emptyDatabase(), state); await client.query("commit");
      expect((await loadDomain(client)).preferences).toEqual(state.preferences);
      await client.query("begin");
      await client.query("insert into cofrin.accounts(id,user_id,name,type,initial_balance_cents,created_at,updated_at) values('orphan','fda5dca6-d79f-4b27-85da-b7d602c0ec79','Conta','CASH',0,now(),now())");
      await expect(client.query("commit")).rejects.toThrow(/foreign key/);
      await client.query("rollback");
      expect((await loadDomain(client)).accounts).toEqual([]);
    } finally { client.release(); }
  });
  it("persists all domain tables and reloads them after recreating the adapter", async () => {
    const fixture = structuredClone(demoDatabase);
    // Historical demo rows used CREDIT against a bank account; the live API rejects that.
    const cardIds = new Set(fixture.creditCards.map((card) => card.id));
    for (const transaction of fixture.transactions)
      if (transaction.paymentMethod === "CREDIT" && !cardIds.has(transaction.creditCardId ?? transaction.accountId)) transaction.paymentMethod = "DEBIT";
    const client = await pool.connect();
    try {
      await client.query("begin");
      await saveDomain(client, emptyDatabase(), fixture);
      await client.query("commit");
      const restored = await loadDomain(client);
      expect(encodeDomain(restored)).toEqual(encodeDomain(fixture));
      expect(restored.users).toEqual([]);
      expect(restored.sessions).toEqual([]);
      const amount = await client.query("select amount_cents from cofrin.transactions where id=$1", [demoDatabase.transactions[0].id]);
      expect(Number(amount.rows[0].amount_cents)).toBe(Math.round(demoDatabase.transactions[0].amount * 100));
    } finally { client.release(); }
  });

  it("commits before returning success and survives a new API instance", async () => {
    const store = new PostgresDatabase(pool);
    const app = express().use(store.middleware).post("/create", (_req, res) => {
      database.accounts.push({ ...demoDatabase.accounts[0], id: "new-account" });
      res.status(201).json({ saved: true });
    });
    expect((await request(app).post("/create")).status).toBe(201);
    const restarted = express().use(new PostgresDatabase(pool).middleware).get("/accounts", (_req, res) => res.json(database.accounts));
    expect((await request(restarted).get("/accounts")).body).toEqual([expect.objectContaining({ id: "new-account" })]);
  });

  it("rolls back all mutations on an error response", async () => {
    const app = express().use(new PostgresDatabase(pool).middleware).post("/fail", (_req, res) => {
      database.accounts.push({ ...demoDatabase.accounts[0], id: "not-saved" });
      res.status(400).json({ error: "rejected" });
    });
    expect((await request(app).post("/fail")).status).toBe(400);
    expect((await db.query("select id from cofrin.accounts")).rows).toEqual([]);
  });

  it("returns 503 and rolls back when commit fails, without leaking a success cookie", async () => {
    const before = releases;
    failCommit = true;
    const app = express().use(new PostgresDatabase(pool).middleware).post("/fail", (_req, res) => {
      database.accounts.push({ ...demoDatabase.accounts[0], id: "not-saved" });
      res.cookie("test", "secret");
      res.status(201).json({ saved: true });
    });
    const result = await request(app).post("/fail");
    expect(result.status).toBe(503);
    expect(result.headers["set-cookie"]).toBeUndefined();
    expect(result.body.error.code).toBe("STORAGE_UNAVAILABLE");
    expect((await db.query("select id from cofrin.accounts")).rows).toEqual([]);
    expect(releases).toBe(before + 1);
  });

  it("keeps simultaneous operations from overwriting an earlier committed update", async () => {
    const app = express().use(new PostgresDatabase(pool).middleware).post("/create/:id", (_req, res) => {
      database.accounts.push({ ...demoDatabase.accounts[0], id: String(_req.params.id) });
      res.status(201).json({ saved: true });
    });
    const results = await Promise.all([request(app).post("/create/one"), request(app).post("/create/two")]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect((await db.query("select id from cofrin.accounts order by id")).rows).toEqual([{ id: "one" }, { id: "two" }]);
  });

  it("denies domain tables to browser roles and does not grant backend access to other schemas", async () => {
    const result = await db.query("select has_table_privilege('anon','cofrin.accounts','select') as anon, has_table_privilege('authenticated','cofrin.accounts','select') as authenticated, has_table_privilege('cofrin_api','cofrin.accounts','select') as backend, has_table_privilege('cofrin_api','auth.users','select') as auth_users");
    expect(result.rows[0]).toEqual({ anon: false, authenticated: false, backend: true, auth_users: false });
  });

  it("persists a real transfer atomically and prevents simultaneous overdrafts", async () => {
    const state = emptyDatabase();
    const owner = demoDatabase.profiles[0].userId;
    const stamp = new Date().toISOString();
    state.accounts = [{ id: "source", userId: owner, name: "Conta", type: "CHECKING", initialBalance: 100, createdAt: stamp, updatedAt: stamp }];
    state.piggyBanks = [{ id: "target", userId: owner, name: "Meta", description: "", targetAmount: 500, currentAmount: 0, status: "ACTIVE", movements: [], createdAt: stamp, updatedAt: stamp }];
    const client = await pool.connect();
    try { await client.query("begin"); await saveDomain(client, emptyDatabase(), state); await client.query("commit"); } finally { client.release(); }
    const app = express().use(new PostgresDatabase(pool).middleware).post("/transfer", (_req, res) => {
      try { res.status(201).json(transferAccountToPiggy(owner, "target", "source", 80)); }
      catch (error) { res.status(400).json({ error: "Saldo insuficiente" }); }
    });
    const results = await Promise.all([request(app).post("/transfer"), request(app).post("/transfer")]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    const restarted = express().use(new PostgresDatabase(pool).middleware).get("/state", (_req, res) => res.json({ balance: accountBalance("source"), piggy: database.piggyBanks[0], transactions: database.transactions }));
    const saved = (await request(restarted).get("/state")).body;
    expect(saved.balance).toBe(20);
    expect(saved.piggy.currentAmount).toBe(80);
    expect(saved.piggy.movements).toHaveLength(1);
    expect(saved.transactions).toHaveLength(1);
    expect(saved.transactions[0].amount).toBe(80);
  });

  it("allows profile uploads only for the current live session and owner", async () => {
    const owner = demoDatabase.profiles[0].userId;
    const other = demoDatabase.profiles[1].userId;
    const session = "47c4ee6e-bdb4-419e-a2e1-5011da950832";
    await db.query("insert into cofrin.sessions(id,user_id) values($1,$2)", [session, owner]);
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: owner, session_id: session, role: "authenticated" })]);
      await db.query("insert into storage.objects(bucket_id,name) values('cofrin-media',$1)", [`avatars/${owner}/1.webp`]);
      await expect(db.query("insert into storage.objects(bucket_id,name) values('cofrin-media',$1)", [`avatars/${other}/1.webp`])).rejects.toThrow(/row-level security/);
      await db.exec("reset role");
      await db.query("update cofrin.sessions set revoked_at=now() where id=$1", [session]);
      await db.exec("set role authenticated");
      await expect(db.query("insert into storage.objects(bucket_id,name) values('cofrin-media',$1)", [`avatars/${owner}/2.webp`])).rejects.toThrow(/row-level security/);
    } finally { await db.exec("reset role"); }
  });

  it("rolls back an abandoned request and releases its connection before another request", async () => {
    let entered!: () => void;
    let resume!: () => void;
    const started = new Promise<void>((done) => { entered = done; });
    const suspended = new Promise<void>((done) => { resume = done; });
    const app = express().use(new PostgresDatabase(pool).middleware).post("/abandon", async (_req, res) => {
      database.accounts.push({ ...demoDatabase.accounts[0], id: "abandoned" });
      entered(); await suspended; res.json({ saved: true });
    }).get("/accounts", (_req, res) => res.json(database.accounts));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const controller = new AbortController();
    const abandoned = fetch(`http://127.0.0.1:${address.port}/abandon`, { method: "POST", signal: controller.signal }).catch(() => undefined);
    try {
      await started; controller.abort(); await abandoned;
      const accounts = await request(app).get("/accounts");
      expect(accounts.status).toBe(200);
      expect(accounts.body).toEqual([]);
      expect((await db.query("select id from cofrin.accounts")).rows).toEqual([]);
    } finally {
      resume(); server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
