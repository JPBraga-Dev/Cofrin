import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import pg from "pg";

// Administrative bootstrap only. Never used by the running API and never prints secrets.
// Supply credentials through your local environment, not command-line arguments.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const adminUrl = process.env.COFRIN_ADMIN_DATABASE_URL;
if (!adminUrl) throw new Error("Defina COFRIN_ADMIN_DATABASE_URL localmente com a conexão administrativa do seu Supabase. Não envie senhas pelo chat.");
let url;
try { url = new URL(adminUrl); } catch { throw new Error("COFRIN_ADMIN_DATABASE_URL inválida; use uma URL PostgreSQL válida sem compartilhá-la no chat."); }
const projectRef = process.env.COFRIN_PROJECT_REF ?? "xrmiiwzczcijobapxhga";
if (!url.hostname.endsWith(".pooler.supabase.com") && url.hostname !== `db.${projectRef}.supabase.co`)
  throw new Error("A conexão deve apontar para o Supabase aprovado.");
if (url.hostname.endsWith(".pooler.supabase.com") && url.username !== `postgres.${projectRef}`)
  throw new Error("A conexão do pooler deve usar o projeto Supabase aprovado.");
for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(key);
const ca = await readFile(process.env.DATABASE_CA_FILE || resolve(root, "backend/certs/supabase-prod-ca-2021.crt"), "utf8");
const client = new pg.Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) }, connectionTimeoutMillis: 10_000 });
try {
  await client.connect();
  await client.query("begin");
  await client.query("select pg_advisory_xact_lock(80312026)");
  const profiles = await client.query("select to_regclass('cofrin.profiles') as profiles");
  if (!profiles.rows[0]?.profiles) throw new Error("A migration de Supabase Auth deve estar aplicada primeiro.");
  const domain = await client.query("select to_regclass('cofrin.persistence_metadata') as metadata");
  if (!domain.rows[0]?.metadata) await client.query(await readFile(resolve(root, "supabase/migrations/20261208000247_cofrin_relational_3nf.sql"), "utf8"));
  if (Number((await client.query("select version from cofrin.persistence_metadata where id=1")).rows[0]?.version) !== 2)
    throw new Error("O banco exige a estrutura relacional 3FN versão 2 antes da ativação.");
  const media = await client.query("select to_regprocedure('cofrin.active_session()') as function");
  if (!media.rows[0]?.function) await client.query(await readFile(resolve(root, "supabase/migrations/20261207182340_cofrin_profile_media.sql"), "utf8"));
  const existingLogin = await client.query("select rolcanlogin from pg_roles where rolname='cofrin_api'");
  if (existingLogin.rows[0]?.rolcanlogin && process.env.COFRIN_ROTATE_DATABASE_PASSWORD !== "true")
    throw new Error("A role já tem credencial. Use a conexão existente; rotação exige COFRIN_ROTATE_DATABASE_PASSWORD=true e atualizar as outras instâncias.");
  const password = randomBytes(48).toString("base64url");
  const statement = await client.query("select format('alter role cofrin_api login password %L',$1::text) as sql", [password]);
  await client.query(statement.rows[0].sql);
  await client.query("commit");
  const backendUrl = new URL(url.toString());
  backendUrl.username = url.hostname.endsWith(".pooler.supabase.com") ? `cofrin_api.${projectRef}` : "cofrin_api";
  backendUrl.password = password;
  const path = resolve(root, "backend/.env");
  let env = await readFile(path, "utf8").catch((error) => { if (error.code === "ENOENT") return ""; throw error; });
  function set(name, value) {
    const pattern = new RegExp(`^${name}=.*$`, "m");
    env = pattern.test(env) ? env.replace(pattern, () => `${name}=${value}`) : `${env.trimEnd()}\n${name}=${value}\n`;
  }
  set("DATABASE_URL", backendUrl.toString()); set("DATA_SOURCE", "supabase"); set("DATABASE_FILE", ""); set("MEDIA_PROVIDER", "supabase");
  set("AUTH_PROVIDER", "supabase");
  await writeFile(path, env, { mode: 0o600 });
  console.log("Tabelas e mídia configuradas. Credencial restrita salva somente em backend/.env; arquivo financeiro anterior preservado. Configure DATABASE_URL também na hospedagem.");
} catch (error) {
  try { await client.query("rollback"); } catch { /* Closing the failed connection below. */ }
  console.error(error instanceof Error ? error.message : "Não foi possível configurar a persistência.");
  process.exitCode = 1;
} finally { await client.end(); }
