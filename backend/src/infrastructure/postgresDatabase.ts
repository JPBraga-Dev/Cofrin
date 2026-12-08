import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { RequestHandler } from "express";
import { databaseContext, transactionEffectsContext, type DatabaseState, type TransactionEffects } from "../data/databaseContext.js";
import { decodeDomain, encodeDomain } from "./domainCodec.js";
import { readRelationalRows, writeRelationalRows } from "./relationalRows.js";
import type { Profile } from "../core/types.js";
import { AppError } from "../core/appError.js";

export interface DatabaseClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  release(error?: Error): void;
}
export interface DatabasePool { connect(): Promise<DatabaseClient>; end(): Promise<void> }
export const usesPostgresData = () => ["supabase", "postgres"].includes(process.env.DATA_SOURCE ?? "");
const transactionContext = new AsyncLocalStorage<boolean>();
export const hasPostgresTransaction = () => transactionContext.getStore() === true;

function profileFromRow(row: Record<string, unknown>): Profile {
  const time = (value: unknown) => value instanceof Date ? value.toISOString() : String(value);
  return { userId: String(row.user_id), displayName: String(row.display_name), username: String(row.username), bio: row.bio ? String(row.bio) : undefined,
    avatarPath: row.avatar_path ? String(row.avatar_path) : undefined, avatarVersion: Number(row.avatar_version), coverPath: row.cover_path ? String(row.cover_path) : undefined,
    coverVersion: Number(row.cover_version), createdAt: time(row.created_at), updatedAt: time(row.updated_at) };
}

async function finishEffects(effects: TransactionEffects, state: "committed" | "rolledback") {
  effects.state = state;
  const actions = state === "committed" ? effects.afterCommit : effects.rollback.slice().reverse();
  for (const action of actions) {
    try { await action(); } catch { console.error("Não foi possível limpar uma mídia após a transação."); }
  }
}

export async function loadDomain(client: DatabaseClient): Promise<DatabaseState> {
  const rows = await readRelationalRows(client);
  const profiles = await client.query("select * from cofrin.profiles order by created_at, user_id");
  return decodeDomain(rows, profiles.rows.map(profileFromRow));
}

export async function saveDomain(client: DatabaseClient, before: DatabaseState, after: DatabaseState) {
  const previous = encodeDomain(before);
  const next = encodeDomain(after);
  const oldProfiles = new Map(before.profiles.map((profile) => [profile.userId, JSON.stringify(profile)]));
  for (const profile of after.profiles) {
    if (oldProfiles.get(profile.userId) === JSON.stringify(profile)) continue;
    await client.query(`insert into cofrin.profiles(user_id,display_name,username,bio,avatar_path,avatar_version,cover_path,cover_version,created_at,updated_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(user_id) do update set display_name=excluded.display_name,
      username=excluded.username,bio=excluded.bio,avatar_path=excluded.avatar_path,avatar_version=excluded.avatar_version,
      cover_path=excluded.cover_path,cover_version=excluded.cover_version,updated_at=excluded.updated_at`,
    [profile.userId, profile.displayName, profile.username, profile.bio ?? null, profile.avatarPath ?? null, profile.avatarVersion,
      profile.coverPath ?? null, profile.coverVersion, profile.createdAt, profile.updatedAt]);
  }
  await writeRelationalRows(client, previous, next);
}

/** Transactional bridge for the beta's existing synchronous domain services. */
export class PostgresDatabase {
  constructor(private readonly pool: DatabasePool) {}

  async verify() {
    const client = await this.pool.connect();
    try {
      const result = await client.query("select version from cofrin.persistence_metadata where id=1");
      if (Number(result.rows[0]?.version) !== 2) throw new Error("Aplique a migration relacional 3FN do Cofrin antes de iniciar.");
      await client.query("select id from cofrin.accounts limit 0");
      const role = await client.query("select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname=current_user");
      if (role.rows[0]?.name !== "cofrin_api" || role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls)
        throw new Error("DATABASE_URL deve usar a role restrita cofrin_api, sem superuser ou BYPASSRLS.");
    } finally { client.release(); }
  }

  readonly middleware: RequestHandler = (req, res, next) => {
    if (req.path === "/health") return next();
    void (async () => {
      const client = await this.pool.connect();
      let began = false;
      try {
        await client.query("begin"); began = true;
        await client.query("set local statement_timeout='15s'");
        await client.query("set local lock_timeout='10s'");
        await client.query("set local idle_in_transaction_session_timeout='60s'");
        // A database-level transaction lock coordinates multiple API instances.
        await client.query("select pg_advisory_xact_lock(80312026)");
        if (res.destroyed) { await client.query("rollback"); client.release(); return; }
        const draft = await loadDomain(client);
        const before = structuredClone(draft);
        const effects: TransactionEffects = { state: "pending", afterCommit: [], rollback: [] };
        const originalEnd = res.end;
        let finishing = false;
        let released = false;
        const release = (error?: Error) => { if (!released) { released = true; client.release(error); } };
        const timer = setTimeout(() => {
          if (!finishing && !res.destroyed) res.status(503).json({ error: { code: "STORAGE_TIMEOUT", message: "A operação demorou demais. Tente novamente." } });
        }, 45_000);
        timer.unref();
        const finalize = async (args?: unknown[]) => {
          if (finishing) return;
          finishing = true;
          clearTimeout(timer);
          let failure: Error | undefined;
          try {
            if (args && res.statusCode < 400 && !res.destroyed) {
              await saveDomain(client, before, draft);
              if (res.destroyed) throw new Error("Requisição cancelada antes do commit.");
              await client.query("commit");
              await finishEffects(effects, "committed");
            } else {
              await client.query("rollback");
              await finishEffects(effects, "rolledback");
            }
          } catch (error) {
            failure = error instanceof Error ? error : new Error("Falha na transação.");
            try { await client.query("rollback"); } catch { /* Destroy the connection on release. */ }
            await finishEffects(effects, "rolledback");
            if (args && !res.destroyed) {
              res.removeHeader("Set-Cookie"); res.removeHeader("Content-Length"); res.removeHeader("ETag"); res.removeHeader("Location");
              res.statusCode = 503; res.setHeader("Content-Type", "application/json; charset=utf-8");
              args = [JSON.stringify({ error: { code: "STORAGE_UNAVAILABLE", message: "Não foi possível salvar os dados. Tente novamente." } })];
            }
            console.error("Operação PostgreSQL descartada; nenhuma resposta de sucesso foi enviada.");
          } finally {
            res.removeListener("close", discard);
            release(failure);
          }
          if (args && !res.destroyed) Reflect.apply(originalEnd, res, args);
        };
        const discard = () => { void finalize(); };
        res.once("close", discard);
        res.end = ((...args: unknown[]) => { void finalize(args); return res; }) as typeof res.end;
        transactionContext.run(true, () => databaseContext.run(draft, () => transactionEffectsContext.run(effects, next)));
      } catch (error) {
        if (began) { try { await client.query("rollback"); } catch { /* release destroys failed connection */ } }
        client.release(error instanceof Error ? error : new Error("Falha PostgreSQL."));
        next(new AppError(503, "STORAGE_UNAVAILABLE", "Armazenamento PostgreSQL indisponível. Tente novamente."));
      }
    })().catch(next);
  };

  close() { return this.pool.end(); }
}

export function createPostgresDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATA_SOURCE=supabase exige DATABASE_URL da role cofrin_api.");
  const url = new URL(connectionString);
  if (!url.username.startsWith("cofrin_api")) throw new Error("Use a conexão PostgreSQL dedicada à role cofrin_api.");
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const projectHost = new URL(process.env.SUPABASE_URL ?? "https://xrmiiwzczcijobapxhga.supabase.co").hostname;
  if (local || (!url.hostname.endsWith(".pooler.supabase.com") && url.hostname !== `db.${projectHost}`))
    throw new Error("A aplicação só pode conectar ao PostgreSQL do Supabase configurado.");
  for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(key);
  const ca = readFileSync(process.env.DATABASE_CA_FILE || fileURLToPath(new URL("../../certs/supabase-prod-ca-2021.crt", import.meta.url)), "utf8");
  const pool = new pg.Pool({ connectionString: url.toString(), ssl: local ? undefined : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000, application_name: "cofrin-api" });
  pool.on("error", () => console.error("Conexão PostgreSQL ociosa foi encerrada."));
  controlPool = new pg.Pool({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca }, max: 1, connectionTimeoutMillis: 10_000, application_name: "cofrin-control" });
  controlPool.on("error", () => console.error("Conexão de controle Supabase encerrada."));
  return new PostgresDatabase(pool as unknown as DatabasePool);
}

let activeDatabase: PostgresDatabase | undefined;
let controlPool: pg.Pool | undefined;
export async function consumePersistentRateLimit(key: string, max: number, windowMs: number) {
  if (!controlPool) throw new AppError(503, "STORAGE_UNAVAILABLE", "Supabase indisponível.");
  const result = await controlPool.query(`insert into cofrin.rate_limits(id,window_started_at,attempts) values($1,now(),1)
    on conflict(id) do update set attempts=case when cofrin.rate_limits.window_started_at<=now()-($2::bigint*interval '1 millisecond') then 1 else cofrin.rate_limits.attempts+1 end,
    window_started_at=case when cofrin.rate_limits.window_started_at<=now()-($2::bigint*interval '1 millisecond') then now() else cofrin.rate_limits.window_started_at end
    returning attempts, greatest(0,$2-extract(epoch from (now()-window_started_at))*1000) as retry_ms`, [key, windowMs]);
  return { allowed: Number(result.rows[0].attempts) <= max, retryAfterMs: Number(result.rows[0].retry_ms) };
}
export async function closePersistentControlPool() { await controlPool?.end(); controlPool = undefined; }
export async function configurePostgresDatabase() {
  if (activeDatabase) throw new Error("Armazenamento PostgreSQL já configurado.");
  const database = createPostgresDatabase();
  try { await database.verify(); } catch (error) { await database.close(); throw error; }
  activeDatabase = database;
  return database;
}
export const postgresDatabaseMiddleware: RequestHandler = (req, res, next) => {
  if (activeDatabase) return activeDatabase.middleware(req, res, next);
  if (process.env.NODE_ENV === "test" || req.path === "/health") return next();
  return next(new AppError(503, "STORAGE_UNAVAILABLE", "A conexão com o Supabase não foi iniciada."));
};
