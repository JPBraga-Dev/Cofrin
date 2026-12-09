import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Group, GroupExpense } from "../src/core/types.js";
import { database } from "../src/data/databaseContext.js";
import { groupSettlements, markSettlementPaid } from "../src/http/controllers.js";
import { errorHandler } from "../src/http/errorHandler.js";
import { asyncHandler } from "../src/http/security.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

const payer = SEED_USER_IDS.joao;
const debtor = SEED_USER_IDS.maria;
const stamp = "2026-12-09T00:00:00.000Z";
let snapshot: typeof database;
let group: Group;
const expense = (id: string): GroupExpense => ({ id, groupId: "settlement-test", description: "Despesa dividida", amount: 100, paidByUserId: payer, date: "2026-12-09", category: "other", splitType: "EQUAL", paymentSource: "MEMBER", createdAt: stamp, splits: [payer, debtor].map((userId) => ({ id: `${id}-${userId}`, expenseId: id, userId, amount: 50, status: "PENDING" })) });
beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(database).map((key) => [key, Reflect.get(database, key)]))) as typeof database;
  group = { id: "settlement-test", ownerId: payer, name: "Acertos", description: "", type: "OTHER", status: "ACTIVE", contributions: [], expenses: [expense("first")], members: [payer, debtor].map((userId) => ({ id: userId, groupId: "settlement-test", userId, role: userId === payer ? "OWNER" : "MEMBER", expectedContribution: 0, balance: 0, joinedAt: stamp, status: "ACTIVE" })), settlements: [{ id: `${debtor}-${payer}`, groupId: "settlement-test", fromUserId: debtor, toUserId: payer, amount: 50, status: "PAID", settledAt: stamp }], createdAt: stamp, updatedAt: stamp };
  database.groups = [group];
});
afterEach(() => Object.assign(database, snapshot));
const app = express().use(express.json()).use((req, _res, next) => {
  req.auth = { user: { id: req.get("x-test-user") ?? debtor } as NonNullable<typeof req.auth>["user"], session: {} as NonNullable<typeof req.auth>["session"] };
  next();
}).get("/groups/:id/settlements", asyncHandler(groupSettlements)).patch("/groups/:id/settlements/:settlementId/pay", asyncHandler(markSettlementPaid)).use(errorHandler);

describe("group settlement status", () => {
  it("retains confirmation when the calculated settlement has not changed", async () => {
    const result = await request(app).get("/groups/settlement-test/settlements");
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual([expect.objectContaining({ amount: 50, status: "PAID", settledAt: stamp })]);
  });
  it("does not mark a recalculated debt as paid using an older amount for the same pair", async () => {
    group.expenses.push(expense("second"));
    const result = await request(app).get("/groups/settlement-test/settlements");
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual([expect.objectContaining({ amount: 100, status: "SUGGESTED" })]);
    expect(result.body.data[0].settledAt).toBeUndefined();
  });
  it("only lets the debtor confirm a settlement and hides the group from outsiders", async () => {
    const path = `/groups/settlement-test/settlements/${debtor}-${payer}/pay`;
    expect((await request(app).patch(path).set("x-test-user", payer)).status).toBe(403);
    expect((await request(app).get("/groups/settlement-test/settlements").set("x-test-user", SEED_USER_IDS.lucas)).status).toBe(404);
    expect((await request(app).patch(path).set("x-test-user", debtor)).status).toBe(200);
  });
});
