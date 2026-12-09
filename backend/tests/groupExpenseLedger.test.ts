import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";
import { accountBalance } from "../src/services/accountService.js";
import { createSplits, groupFund } from "../src/services/groupFinanceService.js";
import { registerGroupExpense } from "../src/services/transferService.js";
import { fromCents, toCents } from "../src/core/money.js";

const group = () => mockDatabase.groups.find((item) => item.id === "g1")!;
let expensesBefore = [...group().expenses];
let movementsBefore = [...(group().fundMovements ?? [])];
let updatedAtBefore = group().updatedAt;
let transactionCount = mockDatabase.transactions.length;

beforeEach(() => {
  expensesBefore = [...group().expenses];
  movementsBefore = [...(group().fundMovements ?? [])];
  updatedAtBefore = group().updatedAt;
  transactionCount = mockDatabase.transactions.length;
});

afterEach(() => {
  group().expenses = expensesBefore;
  group().fundMovements = movementsBefore;
  group().updatedAt = updatedAtBefore;
  mockDatabase.transactions.splice(0, mockDatabase.transactions.length - transactionCount);
});

const input = (overrides: Partial<Parameters<typeof registerGroupExpense>[2]> = {}) => ({
  description: "Passeio de buggy",
  amount: 300.1,
  paidByUserId: SEED_USER_IDS.joao,
  date: "2026-09-04",
  category: "leisure",
  splitType: "EQUAL" as const,
  paymentSource: "MEMBER" as const,
  participants: group().members.map((member) => ({ userId: member.userId })),
  ...overrides,
});

describe("group expense ledger", () => {
  it("debits the selected private account when the authenticated member pays", () => {
    const balanceBefore = accountBalance("main");
    const result = registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ sourceAccountId: "main" }));

    expect(accountBalance("main")).toBe(fromCents(toCents(balanceBefore) - toCents(300.1)));
    expect(result.transaction).toMatchObject({ type: "EXPENSE", financialScope: "PERSONAL", accountId: "main", groupId: "g1" });
    expect(result.expense.financialTransactionId).toBe(result.transaction?.id);
  });

  it("uses only the shared fund when GROUP_FUND is selected", () => {
    const fundBefore = groupFund(group());
    const privateBalanceBefore = accountBalance("main");
    const result = registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ paymentSource: "GROUP_FUND", sourceAccountId: undefined }));

    expect(groupFund(group())).toBe(fundBefore - 300.1);
    expect(accountBalance("main")).toBe(privateBalanceBefore);
    expect(result.transaction).toMatchObject({ financialScope: "SHARED", paymentMethod: "GROUP_FUND" });
    expect(result.fundMovement?.expenseId).toBe(result.expense.id);
  });

  it("records another member's payment without touching any private account", () => {
    const balancesBefore = mockDatabase.accounts.map((account) => [account.id, accountBalance(account.id)] as const);
    const result = registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ paidByUserId: SEED_USER_IDS.maria }));

    expect(result.transaction).toBeUndefined();
    expect(result.expense.paidByUserId).toBe(SEED_USER_IDS.maria);
    expect(mockDatabase.accounts.map((account) => [account.id, accountBalance(account.id)] as const)).toEqual(balancesBefore);
  });

  it("rejects insufficient shared funds without partial writes", () => {
    const transactionCountBefore = mockDatabase.transactions.length;
    const expenseCountBefore = group().expenses.length;
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ amount: groupFund(group()) + 0.01, paymentSource: "GROUP_FUND" }))).toThrow("Saldo insuficiente");
    expect(mockDatabase.transactions).toHaveLength(transactionCountBefore);
    expect(group().expenses).toHaveLength(expenseCountBefore);
  });

  it.each(["PERCENTAGE", "SHARES"] as const)("preserves a two-cent expense without negative %s allocations", (splitType) => {
    const participants = ["a", "b", "c", "d"].map((userId) => ({ userId, percentage: 25, shares: 1 }));
    const splits = createSplits("tiny-expense", 0.02, participants.map((item) => item.userId), splitType, participants);
    expect(splits.map((item) => item.amount)).toEqual([0.01, 0.01, 0, 0]);
    expect(splits.reduce((total, item) => total + toCents(item.amount), 0)).toBe(2);
  });

  it("uses the largest fractional remainders instead of giving the final participant a rounding debt", () => {
    const participants = [{ userId: "a", shares: 1 }, { userId: "b", shares: 2 }, { userId: "c", shares: 3 }];
    const splits = createSplits("weighted", 0.05, ["a", "b", "c"], "SHARES", participants);
    expect(splits.map((item) => item.amount)).toEqual([0.01, 0.02, 0.02]);
    expect(splits.reduce((total, item) => total + toCents(item.amount), 0)).toBe(5);
  });

  it("rejects invalid weights and manual divisions that change after normalization to cents", () => {
    expect(() => createSplits("negative", 1, ["a", "b"], "PERCENTAGE", [{ userId: "a", percentage: -1 }, { userId: "b", percentage: 101 }])).toThrow();
    expect(() => createSplits("nan", 1, ["a"], "SHARES", [{ userId: "a", shares: NaN }])).toThrow();
    expect(() => createSplits("manual", 0.01, ["a", "b"], "MANUAL", [{ userId: "a", amount: 0.005 }, { userId: "b", amount: 0.005 }])).toThrow();
    expect(() => createSplits("foreign", 1, ["a", "b"], "SHARES", [{ userId: "a", shares: 1 }, { userId: "c", shares: 1 }])).toThrow();
  });

  it("rejects repeated participants before recording an expense", () => {
    const transactionsBefore = mockDatabase.transactions.length;
    const expensesBefore = group().expenses.length;
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({
      paymentSource: "GROUP_FUND", participants: [{ userId: SEED_USER_IDS.joao }, { userId: SEED_USER_IDS.joao }],
    }))).toThrow(/repetid|duplicad/i);
    expect(mockDatabase.transactions).toHaveLength(transactionsBefore);
    expect(group().expenses).toHaveLength(expensesBefore);
  });

  it("rejects an empty participant division and sub-cent expenses before recording anything", () => {
    const transactionsBefore = mockDatabase.transactions.length;
    const expensesBefore = group().expenses.length;
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ paymentSource: "GROUP_FUND", participants: [] }))).toThrow(/participante/i);
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ amount: 0.001, paymentSource: "GROUP_FUND" }))).toThrow(/centavo/i);
    expect(mockDatabase.transactions).toHaveLength(transactionsBefore);
    expect(group().expenses).toHaveLength(expensesBefore);
  });

  it("rejects a foreign participant, an inactive payer and access to another member's private account", () => {
    const transactionsBefore = mockDatabase.transactions.length;
    const expensesBefore = group().expenses.length;
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ participants: [{ userId: "not-a-member" }] }))).toThrow();
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ paidByUserId: "not-a-member" }))).toThrow(/participante ativo/i);
    expect(() => registerGroupExpense(SEED_USER_IDS.joao, "g1", input({ paidByUserId: SEED_USER_IDS.maria, sourceAccountId: "main" }))).toThrow(/conta privada/i);
    expect(mockDatabase.transactions).toHaveLength(transactionsBefore);
    expect(group().expenses).toHaveLength(expensesBefore);
  });
});
