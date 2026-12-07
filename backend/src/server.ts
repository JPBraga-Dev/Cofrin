import { app } from "./app.js";
import { configureFileDatabase } from "./infrastructure/fileDatabase.js";
import { supabaseConfig, usesSupabaseAuth } from "./infrastructure/supabaseClient.js";

const production = process.env.NODE_ENV === "production";
const temporaryPreview = process.env.TEMPORARY_PREVIEW === "true";
if (process.env.AUTH_PROVIDER && !["local", "supabase"].includes(process.env.AUTH_PROVIDER)) throw new Error("AUTH_PROVIDER inválido.");
if (usesSupabaseAuth()) {
  supabaseConfig();
  if (production && (!process.env.AUTH_COOKIE_SECRET || process.env.AUTH_COOKIE_SECRET.length < 32))
    throw new Error("Configure AUTH_COOKIE_SECRET com pelo menos 32 caracteres.");
}
if (process.env.DATA_SOURCE === "file" && !process.env.DATABASE_FILE)
  throw new Error("DATA_SOURCE=file exige DATABASE_FILE.");
if (production && !process.env.DATABASE_FILE && !temporaryPreview) throw new Error("Produção exige DATABASE_FILE ou TEMPORARY_PREVIEW=true para a prévia descartável.");
if (production && (!process.env.PUBLIC_APP_ORIGIN || !process.env.ALLOWED_ORIGINS))
  throw new Error("Configure PUBLIC_APP_ORIGIN e ALLOWED_ORIGINS antes de publicar.");
if (process.env.DATA_SOURCE && !["file", "mock", "memory"].includes(process.env.DATA_SOURCE))
  throw new Error("Fonte de dados ainda não implementada. Esta beta suporta file e mock local.");
if (production && process.env.DATA_SOURCE === "mock") throw new Error("Modo mock não pode ser publicado.");
if (temporaryPreview) console.info("Prévia temporária: dados apagados ao reiniciar o servidor.");

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error("PORT inválida.");
const storage = process.env.DATABASE_FILE ? configureFileDatabase(process.env.DATABASE_FILE) : undefined;
const server = app.listen(port, "0.0.0.0", () => console.log(`Cofrin API listening on port ${port}`));
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => { console.error("Prazo de encerramento excedido."); process.exit(1); }, 15_000);
  deadline.unref();
  server.close((error) => {
    if (!storage) { clearTimeout(deadline); process.exitCode = error ? 1 : 0; return; }
    void storage.close().then(() => { clearTimeout(deadline); process.exitCode = error ? 1 : 0; }).catch(() => { process.exitCode = 1; });
  });
}
server.on("error", (error) => { console.error(error.message); shutdown(); process.exitCode = 1; });
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
