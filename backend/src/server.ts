import { app } from "./app.js";
import { supabaseConfig, usesSupabaseAuth } from "./infrastructure/supabaseClient.js";
import { configurePostgresDatabase, usesPostgresData, closePersistentControlPool } from "./infrastructure/postgresDatabase.js";

const production = process.env.NODE_ENV === "production";
if (process.env.AUTH_PROVIDER !== "supabase") throw new Error("Cofrin exige AUTH_PROVIDER=supabase. Autenticação local não é permitida.");
if (usesSupabaseAuth()) {
  supabaseConfig();
  if (production && (!process.env.AUTH_COOKIE_SECRET || process.env.AUTH_COOKIE_SECRET.length < 32))
    throw new Error("Configure AUTH_COOKIE_SECRET com pelo menos 32 caracteres.");
}
if (!usesPostgresData()) throw new Error("Cofrin exige DATA_SOURCE=supabase e uma conexão PostgreSQL do Supabase.");
if (production && (!process.env.PUBLIC_APP_ORIGIN || !process.env.ALLOWED_ORIGINS))
  throw new Error("Configure PUBLIC_APP_ORIGIN e ALLOWED_ORIGINS antes de publicar.");
if (usesPostgresData() && !usesSupabaseAuth()) throw new Error("Persistência Supabase exige AUTH_PROVIDER=supabase.");
if (process.env.MEDIA_PROVIDER !== "supabase") throw new Error("Cofrin exige MEDIA_PROVIDER=supabase; uploads locais não são permitidos.");
if (process.env.MEDIA_PROVIDER === "supabase" && (!usesPostgresData() || !usesSupabaseAuth()))
  throw new Error("Mídia Supabase exige persistência Supabase e autenticação configuradas.");
if (usesPostgresData() && process.env.DATABASE_FILE) throw new Error("Remova DATABASE_FILE ao usar DATA_SOURCE=supabase; o arquivo local será preservado.");
if (process.env.SEED_DEMO_DATA === "true" || process.env.TEMPORARY_PREVIEW === "true") throw new Error("Dados de demonstração e prévia em memória não são permitidos na aplicação.");

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error("PORT inválida.");
const storage = await configurePostgresDatabase();
const server = app.listen(port, "0.0.0.0", () => console.log(`Cofrin API listening on port ${port}`));
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => { console.error("Prazo de encerramento excedido."); process.exit(1); }, 15_000);
  deadline.unref();
  server.close((error) => {
    if (!storage) { clearTimeout(deadline); process.exitCode = error ? 1 : 0; return; }
    void Promise.all([storage.close(), closePersistentControlPool()]).then(() => { clearTimeout(deadline); process.exitCode = error ? 1 : 0; }).catch(() => { process.exitCode = 1; });
  });
}
server.on("error", (error) => { console.error(error.message); shutdown(); process.exitCode = 1; });
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
