import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { RequestHandler } from "express";
import { databaseContext, emptyDatabase, transactionEffectsContext, type DatabaseState, type TransactionEffects } from "../../src/data/databaseContext.js";

const stateKeys = Object.keys(emptyDatabase()) as (keyof DatabaseState)[];
const lockedPaths = new Set<string>();
function finishEffects(effects: TransactionEffects, state: "committed" | "rolledback") {
  if (effects.state !== "pending") return;
  effects.state = state;
  const actions = state === "committed" ? effects.afterCommit : effects.rollback.slice().reverse();
  for (const action of actions) {
    try { action(); }
    catch { console.error("Não foi possível concluir a limpeza de mídia da operação."); }
  }
}

function loadState(path: string): DatabaseState {
  if (!existsSync(path)) return emptyDatabase();
  const document: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!document || typeof document !== "object" || !("version" in document) || document.version !== 1 || !("data" in document))
    throw new Error("Formato do armazenamento inválido. O arquivo foi preservado.");
  const data = document.data;
  if (!data || typeof data !== "object" || stateKeys.some((key) => !Array.isArray(Reflect.get(data, key))))
    throw new Error("Estado incompleto no armazenamento. O arquivo foi preservado.");
  return data as DatabaseState;
}

/** Atomic snapshots for the single-instance group beta, not a relational adapter. */
export class FileDatabase {
  private state: DatabaseState;
  private tail: Promise<void> = Promise.resolve();
  private closed = false;
  private closing?: Promise<void>;
  private readonly path: string;
  private readonly lockPath: string;

  constructor(path: string) {
    this.path = resolve(path);
    this.lockPath = `${this.path}.lock`;
    if (lockedPaths.has(this.path)) throw new Error("O armazenamento já está em uso neste processo.");
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    if (existsSync(this.lockPath)) {
      const owner = Number(readFileSync(this.lockPath, "utf8"));
      if (!Number.isInteger(owner) || owner <= 0) throw new Error("Lock de armazenamento inválido; verifique o processo antes de removê-lo.");
      if (owner !== process.pid) {
        try { process.kill(owner, 0); throw new Error("O armazenamento já está em uso por outro processo."); }
        catch (cause) { if (!(cause instanceof Error && "code" in cause && cause.code === "ESRCH")) throw cause; }
      }
      unlinkSync(this.lockPath);
    }
    writeFileSync(this.lockPath, String(process.pid), { flag: "wx", mode: 0o600 });
    lockedPaths.add(this.path);
    try { this.state = loadState(this.path); this.save(this.state); }
    catch (cause) { lockedPaths.delete(this.path); unlinkSync(this.lockPath); throw cause; }
  }

  snapshot(): DatabaseState { return structuredClone(this.state); }

  private save(state: DatabaseState) {
    const temporaryPath = `${this.path}.${process.pid}.tmp`;
    let descriptor: number | undefined;
    try {
      descriptor = openSync(temporaryPath, "w", 0o600);
      writeFileSync(descriptor, JSON.stringify({ version: 1, data: state }), "utf8");
      fsyncSync(descriptor);
      closeSync(descriptor);
      descriptor = undefined;
      renameSync(temporaryPath, this.path);
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
      if (existsSync(temporaryPath)) unlinkSync(temporaryPath);
    }
  }

  private async acquire(): Promise<() => void> {
    let release!: () => void;
    const previous = this.tail;
    this.tail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    if (this.closed) { release(); throw new Error("Armazenamento encerrado."); }
    return release;
  }

  readonly middleware: RequestHandler = (_req, res, next) => {
    void this.acquire().then((release) => {
      if (res.destroyed) { release(); return; }
      const draft = this.snapshot();
      const initialAuditCount = draft.auditLogs.length;
      const effects: TransactionEffects = { state: "pending", afterCommit: [], rollback: [] };
      let completed = false;
      const discard = () => { if (!completed) { completed = true; finishEffects(effects, "rolledback"); release(); } };
      res.once("close", discard);
      const originalEnd = res.end;
      res.end = ((...args: unknown[]) => {
        if (completed) return Reflect.apply(originalEnd, res, args);
        completed = true;
        res.removeListener("close", discard);
        try {
          if (res.statusCode < 400 && !res.destroyed) {
            const committed = structuredClone(draft);
            this.save(committed);
            this.state = committed;
            finishEffects(effects, "committed");
          } else {
            finishEffects(effects, "rolledback");
            const failures = draft.auditLogs.slice(initialAuditCount).filter((entry) => entry.eventType === "LOGIN_FAILED" || entry.eventType === "AUTHORIZATION_DENIED");
            if (failures.length) {
              const committed = this.snapshot();
              committed.auditLogs.push(...failures);
              this.save(committed);
              this.state = committed;
            }
          }
        } catch {
          finishEffects(effects, "rolledback");
          console.error("Não foi possível persistir a operação; alterações descartadas.");
          res.removeHeader("Set-Cookie");
          res.removeHeader("Content-Length");
          res.removeHeader("ETag");
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          args = [JSON.stringify({ error: { code: "STORAGE_UNAVAILABLE", message: "Não foi possível salvar os dados. Tente novamente." } })];
        } finally { release(); }
        return Reflect.apply(originalEnd, res, args);
      }) as typeof res.end;
      databaseContext.run(draft, () => transactionEffectsContext.run(effects, next));
    }).catch(next);
  };

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    this.closing = (async () => {
      await this.tail;
      if (lockedPaths.delete(this.path) && existsSync(this.lockPath)) unlinkSync(this.lockPath);
    })();
    return this.closing;
  }
}

let activeDatabase: FileDatabase | undefined;
export function configureFileDatabase(path: string) {
  if (activeDatabase) throw new Error("Armazenamento já configurado.");
  activeDatabase = new FileDatabase(path);
  return activeDatabase;
}
export const persistentDatabaseMiddleware: RequestHandler = (req, res, next) => {
  if (activeDatabase) activeDatabase.middleware(req, res, next);
  else next();
};
