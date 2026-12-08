import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { emptyDatabase } from "../backend/dist/data/databaseContext.js";
import { loadDomain, saveDomain, createPostgresDatabase, closePersistentControlPool } from "../backend/dist/infrastructure/postgresDatabase.js";
import pg from "pg";

// Explicit one-off import. The application never loads this file or falls back to it.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = process.argv[2];
if (!source) throw new Error("Informe o backup local que deseja importar.");
const document = JSON.parse(await readFile(resolve(source), "utf8"));
if (document.version !== 1 || !document.data) throw new Error("Backup local inválido.");
const input = { ...emptyDatabase(), ...document.data };
const store = createPostgresDatabase();
await store.verify();
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true, ca: await readFile(resolve(root, "backend/certs/supabase-prod-ca-2021.crt"), "utf8") } });
try {
  await client.connect(); await client.query("begin"); await client.query("select pg_advisory_xact_lock(80312026)");
  const current = await loadDomain(client);
  const accepted = new Set(current.profiles.map((profile) => profile.userId));
  const excluded = input.profiles.filter((profile) => !accepted.has(profile.userId)).map((profile) => profile.userId);
  const copy = structuredClone(current);
  let imported = 0;
  for (const key of ["accounts", "transactions", "piggyBanks", "groups", "budgets", "creditCards", "invoicePayments", "notifications", "friendRequests", "friendships", "conversations", "conversationMembers", "messages", "auditLogs", "preferences"]) {
    for (const row of input[key]) {
      const owners = [row.userId, row.ownerId, row.senderId, row.receiverId, row.userA, row.userB].filter(Boolean);
      if (owners.some((id) => !accepted.has(id))) {
        // Unenrolled legacy identities cannot acquire another user's Auth identity.
        // Refuse to skip any financial history; a zero balance empty legacy account remains in the backup.
        if (key === "accounts" && row.initialBalance === 0 && !input.transactions.some((t) => t.accountId === row.id || t.sourceAccountId === row.id || t.destinationAccountId === row.id)) continue;
        if (key === "auditLogs") { row.metadata = { ...row.metadata, legacyUserId: row.userId }; delete row.userId; }
        else throw new Error(`Registro ${key} exige cadastro da identidade local no Supabase antes da importação.`);
      }
      const identity = (value) => value.id ?? `${value.conversationId}:${value.userId}`;
      const existing = copy[key].find((value) => identity(value) === identity(row));
      if (!existing) { copy[key].push(row); imported++; }
      else if (JSON.stringify(existing) !== JSON.stringify(row)) throw new Error(`Conflito em ${key}; nenhuma alteração foi confirmada.`);
    }
  }
  await saveDomain(client, current, copy);
  await client.query("commit");
  const persisted = await loadDomain(client);
  console.log(JSON.stringify({ imported, accounts: persisted.accounts.length, transactions: persisted.transactions.length, legacyIdentitiesOnlyInBackup: excluded.length }));
} catch (error) { await client.query("rollback").catch(() => {}); throw error; }
finally { await client.end(); await store.close(); await closePersistentControlPool(); }
