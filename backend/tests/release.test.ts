import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { database } from "../src/data/databaseContext.js";
import { FileDatabase } from "../src/infrastructure/fileDatabase.js";
import sharp from "sharp";
import { avatarStorageRoot, coverStorageRoot } from "../src/services/avatarStorage.js";
import { resetRateLimitsForTests } from "../src/http/security.js";
import { resetAuthRateLimitsForTests } from "../src/services/authService.js";

let directory: string;
const stores: FileDatabase[] = [];
const registration = (suffix: string) => ({ displayName: `Pessoa ${suffix}`, username: `grupo.${suffix}`, email: `grupo.${suffix}@example.com`, password: "uma frase senha segura" });
const openDatabase = () => { const store = new FileDatabase(join(directory, "cofrin.json")); stores.push(store); return store; };
const serverFor = (store: FileDatabase) => express().use(store.middleware).use(app);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "cofrin-release-"));
  resetRateLimitsForTests();
  resetAuthRateLimitsForTests();
});
afterEach(async () => {
  for (const store of stores.splice(0)) await store.close();
  rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("group beta without demonstration data", () => {
  it("starts empty, rejects demo credentials and creates a private zero-balance account", async () => {
    const store = openDatabase();
    const beta = serverFor(store);
    const demo = await request(beta).post("/api/auth/login").send({ email: "joao@cofrin.app", password: "CofrinDemo2026!" });
    expect(demo.status).toBe(401);
    const agent = request.agent(beta);
    const created = await agent.post("/api/auth/register").send(registration("zero"));
    expect(created.status).toBe(201);
    const accounts = await agent.get("/api/accounts");
    expect(accounts.status).toBe(200);
    expect(accounts.body.data).toEqual([{ id: expect.any(String), name: "Conta principal", balance: 0 }]);
    const dashboard = await agent.get("/api/dashboard");
    expect(dashboard.body.data).toMatchObject({ totalBalance: 0, income: 0, expenses: 0 });
    for (const path of ["transactions", "piggy-banks", "groups", "budgets", "credit-cards", "notifications", "conversations", "friends"]) {
      const response = await agent.get(`/api/${path}`);
      expect(response.status, path).toBe(200);
      expect(response.body.data, path).toEqual([]);
    }
    expect(store.snapshot().users).toHaveLength(1);
    expect(store.snapshot().profiles).toHaveLength(1);
    expect(store.snapshot().transactions).toHaveLength(0);
    expect(store.snapshot().accounts[0]).toMatchObject({ userId: created.body.data.id, initialBalance: 0 });
  });

  it("preserves login and a real user's own entries after reopening the database", async () => {
    const store = openDatabase();
    const agent = request.agent(serverFor(store));
    const created = await agent.post("/api/auth/register").send(registration("restart"));
    const cookie = (created.headers["set-cookie"] as unknown as string[])[0].split(";")[0];
    const accountId = store.snapshot().accounts[0].id;
    const entry = await agent.post("/api/transactions").send({ type: "INCOME", description: "Receita cadastrada", amount: 125.5, date: "2026-12-04", categoryId: "salary", accountId, paymentMethod: "PIX" });
    expect(entry.status).toBe(201);
    await store.close();
    const reopened = openDatabase();
    const beta = serverFor(reopened);
    const me = await request(beta).get("/api/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(registration("restart").email);
    const accounts = await request(beta).get("/api/accounts").set("Cookie", cookie);
    expect(accounts.body.data[0].balance).toBe(125.5);
    const entries = await request(beta).get("/api/transactions").set("Cookie", cookie);
    expect(entries.body.data).toHaveLength(1);
    expect(entries.body.data[0].description).toBe("Receita cadastrada");
    expect(entries.headers["cache-control"]).toBe("no-store");
  });

  it("serializes concurrent registration and keeps different users' finances isolated", async () => {
    const store = openDatabase();
    const beta = serverFor(store);
    const firstInput = registration("race");
    const results = await Promise.all([
      request(beta).post("/api/auth/register").send(firstInput),
      request(beta).post("/api/auth/register").send({ ...registration("other"), email: firstInput.email.toUpperCase() }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const second = request.agent(beta);
    const created = await second.post("/api/auth/register").send(registration("separate"));
    expect(created.status).toBe(201);
    const foreignAccount = store.snapshot().accounts.find((account) => account.userId !== created.body.data.id)!;
    expect((await second.get(`/api/accounts/${foreignAccount.id}`)).status).toBe(404);
    expect((await second.get("/api/accounts")).body.data).toHaveLength(1);
    expect(store.snapshot().users).toHaveLength(2);
    expect(store.snapshot().accounts).toHaveLength(2);
  });

  it("returns failure and discards changes if saving fails before the response", async () => {
    const store = openDatabase();
    const saved = readFileSync(join(directory, "cofrin.json"), "utf8");
    const blockedWritePath = join(directory, `cofrin.json.${process.pid}.tmp`);
    mkdirSync(blockedWritePath);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await request(serverFor(store)).post("/api/auth/register").send(registration("failure"));
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("STORAGE_UNAVAILABLE");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(store.snapshot().users).toEqual([]);
    expect(readFileSync(join(directory, "cofrin.json"), "utf8")).toBe(saved);
    expect(log).toHaveBeenCalledOnce();
    rmdirSync(blockedWritePath);
    const retry = await request(serverFor(store)).post("/api/auth/register").send(registration("failure"));
    expect(retry.status).toBe(201);
  });

  it("does not erase an invalid existing file or permit another active writer", async () => {
    const store = openDatabase();
    expect(() => new FileDatabase(join(directory, "cofrin.json"))).toThrow("já está em uso");
    await store.close();
    writeFileSync(join(directory, "cofrin.json"), "invalid-json", "utf8");
    expect(() => new FileDatabase(join(directory, "cofrin.json"))).toThrow();
    expect(readFileSync(join(directory, "cofrin.json"), "utf8")).toBe("invalid-json");
  });

  it("keeps failed-authentication audits without committing business mutations", async () => {
    const store = openDatabase();
    const beta = serverFor(store);
    const rejected = await request(beta).post("/api/auth/login").send({ email: "unknown@example.com", password: "wrong-password" });
    expect(rejected.status).toBe(401);
    expect(store.snapshot().users).toEqual([]);
    expect(store.snapshot().auditLogs.map((entry) => entry.eventType)).toEqual(["LOGIN_FAILED"]);
    await store.close();
    expect(openDatabase().snapshot().auditLogs.map((entry) => entry.eventType)).toEqual(["LOGIN_FAILED"]);
  });

  it.each(["avatar", "cover"] as const)("preserves previous %s and removes staged media on snapshot failure", async (kind) => {
    const store = openDatabase();
    const agent = request.agent(serverFor(store));
    const created = await agent.post("/api/auth/register").send(registration(kind));
    const userId = created.body.data.id as string;
    const root = kind === "avatar" ? avatarStorageRoot : coverStorageRoot;
    const mediaDirectory = join(root, userId);
    try {
      const image = await sharp({ create: { width: 128, height: 128, channels: 3, background: "#00aa88" } }).png().toBuffer();
      const first = await agent.post(`/api/profile/${kind}`).attach(kind, image, `${kind}.png`);
      expect(first.status).toBe(200);
      const originalPath = store.snapshot().profiles[0][kind === "avatar" ? "avatarPath" : "coverPath"]!;
      expect(existsSync(join(root, originalPath))).toBe(true);
      const blockedWritePath = join(directory, `cofrin.json.${process.pid}.tmp`);
      mkdirSync(blockedWritePath);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const replacement = await agent.post(`/api/profile/${kind}`).attach(kind, image, `${kind}.png`);
      expect(replacement.status).toBe(503);
      expect(store.snapshot().profiles[0][kind === "avatar" ? "avatarPath" : "coverPath"]).toBe(originalPath);
      expect(readdirSync(mediaDirectory)).toEqual([originalPath.split("/")[1]]);
      const removal = await agent.delete(`/api/profile/${kind}`);
      expect(removal.status).toBe(503);
      expect(existsSync(join(root, originalPath))).toBe(true);
      rmdirSync(blockedWritePath);
      const retry = await agent.post(`/api/profile/${kind}`).attach(kind, image, `${kind}.png`);
      expect(retry.status).toBe(200);
      expect(existsSync(join(root, originalPath))).toBe(false);
      expect(readdirSync(mediaDirectory)).toHaveLength(1);
    } finally { rmSync(mediaDirectory, { recursive: true, force: true }); }
  });

  it("discards late changes from a disconnected request without blocking the next request", async () => {
    const store = openDatabase();
    let entered!: () => void;
    let resume!: () => void;
    let finished!: () => void;
    let disconnected!: () => void;
    const enteredPromise = new Promise<void>((resolve) => { entered = resolve; });
    const gate = new Promise<void>((resolve) => { resume = resolve; });
    const finishedPromise = new Promise<void>((resolve) => { finished = resolve; });
    const disconnectedPromise = new Promise<void>((resolve) => { disconnected = resolve; });
    const beta = express().use(store.middleware);
    beta.get("/slow", async (_req, res) => {
      res.once("close", disconnected);
      entered();
      await gate;
      database.accounts.push({ id: "discarded", userId: "discarded", name: "discarded", type: "CASH", initialBalance: 0, createdAt: "", updatedAt: "" });
      res.json({ ok: true });
      finished();
    });
    beta.get("/state", (_req, res) => res.json(database.accounts));
    const server = beta.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Porta de teste indisponível.");
    const controller = new AbortController();
    try {
      const pending = fetch(`http://127.0.0.1:${address.port}/slow`, { signal: controller.signal }).catch(() => undefined);
      await enteredPromise;
      controller.abort();
      await pending;
      await disconnectedPromise;
      resume();
      await finishedPromise;
      const response = await fetch(`http://127.0.0.1:${address.port}/state`);
      expect(await response.json()).toEqual([]);
      expect(store.snapshot().accounts).toEqual([]);
    } finally {
      resume();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
