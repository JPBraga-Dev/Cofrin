import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { database } from "../src/data/databaseContext.js";
import { createTransaction } from "../src/http/controllers.js";
import { errorHandler } from "../src/http/errorHandler.js";
import { asyncHandler } from "../src/http/security.js";
import { accountBalance } from "../src/services/accountService.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

let saved: typeof database;
beforeEach(() => {
  saved = structuredClone(Object.fromEntries(Object.keys(database).map((key) => [key, Reflect.get(database, key)]))) as typeof database;
  database.transactions = [];
  database.accounts = [{ id: "empty-account", userId: SEED_USER_IDS.joao, name: "Conta zerada", type: "CHECKING", initialBalance: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
});
afterEach(() => Object.assign(database, saved));

const app = express().use(express.json()).use((req, _res, next) => {
  req.auth = { user: { id: SEED_USER_IDS.joao } as NonNullable<typeof req.auth>["user"], session: {} as NonNullable<typeof req.auth>["session"] };
  next();
}).post("/transactions", asyncHandler(createTransaction)).use(errorHandler);
const expense = { type: "EXPENSE", description: "Conta a pagar", amount: 125.5, date: "2026-12-08", categoryId: "other", accountId: "empty-account", paymentMethod: "PIX" };

describe("transaction cash availability", () => {
  it.each(["PENDING", "OVERDUE"])("records an %s obligation without requiring cash or changing the balance", async (status) => {
    const response = await request(app).post("/transactions").send({ ...expense, status });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ amount: 125.5, status });
    expect(accountBalance("empty-account")).toBe(0);
  });

  it("rejects a settled expense without cash as a client error and leaves the ledger unchanged", async () => {
    const response = await request(app).post("/transactions").send({ ...expense, status: "PAID" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect(database.transactions).toHaveLength(0);
  });

  it.each([0.001, 0.004, Number.MAX_SAFE_INTEGER])("rejects a value that cannot be stored as positive safe integer cents: %s", async (amount) => {
    const response = await request(app).post("/transactions").send({ ...expense, type: "INCOME", amount });
    expect(response.status).toBe(400);
    expect(database.transactions).toHaveLength(0);
  });

  it("returns the same normalized cents that will be persisted", async () => {
    const response = await request(app).post("/transactions").send({ ...expense, type: "INCOME", amount: 1.005 });
    expect(response.status).toBe(201);
    expect(response.body.data.amount).toBe(1.01);
    expect(accountBalance("empty-account")).toBe(1.01);
  });
});
