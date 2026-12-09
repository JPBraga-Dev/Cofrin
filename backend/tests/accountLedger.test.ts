import { afterEach, describe, expect, it } from "vitest";
import { mockDatabase } from "../src/data/mockDatabase.js";
import type { Transaction } from "../src/core/types.js";
import { accountBalance, accountsWithBalances } from "../src/services/accountService.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

let transactionCount = 0;
const snapshot = () => { transactionCount = mockDatabase.transactions.length; };
afterEach(() => mockDatabase.transactions.splice(0, mockDatabase.transactions.length - transactionCount));

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: crypto.randomUUID(), userId: SEED_USER_IDS.joao, type: "EXPENSE", nature: "PERSONAL",
    description: "Teste", amount: 1, date: "2026-09-03", categoryId: "other",
    accountId: "main", paymentMethod: "PIX", status: "PAID", recurrenceType: "SINGLE",
    createdAt: "2026-09-03T12:00:00.000Z", updatedAt: "2026-09-03T12:00:00.000Z",
    ...overrides,
  };
}

describe("account ledger", () => {
  it("updates account and available balance for income and cash expense only", () => {
    snapshot();
    const mainBefore = accountBalance("main");
    const availableBefore = accountsWithBalances().reduce((total, account) => total + account.balance, 0);
    mockDatabase.transactions.unshift(
      transaction({ type: "INCOME", amount: 5000, status: "RECEIVED", categoryId: "salary" }),
      transaction({ type: "EXPENSE", amount: 300, categoryId: "food" }),
      transaction({ type: "EXPENSE", amount: 800, accountId: "card-main", paymentMethod: "CREDIT", nature: "CREDIT_CARD" }),
    );
    expect(accountBalance("main")).toBe(mainBefore + 4700);
    expect(accountsWithBalances().reduce((total, account) => total + account.balance, 0)).toBe(availableBefore + 4700);
  });

  it("does not classify an internal transfer as income or expense", () => {
    snapshot();
    const incomeBefore = mockDatabase.transactions.filter((item) => item.type === "INCOME").reduce((total, item) => total + item.amount, 0);
    const expenseBefore = mockDatabase.transactions.filter((item) => item.type === "EXPENSE").reduce((total, item) => total + item.amount, 0);
    mockDatabase.transactions.unshift(transaction({ type: "TRANSFER", nature: "ACCOUNT_TRANSFER", amount: 250, categoryId: "transfer", paymentMethod: "TRANSFER", sourceAccountId: "main", destinationAccountId: "wallet" }));
    const incomeAfter = mockDatabase.transactions.filter((item) => item.type === "INCOME").reduce((total, item) => total + item.amount, 0);
    const expenseAfter = mockDatabase.transactions.filter((item) => item.type === "EXPENSE").reduce((total, item) => total + item.amount, 0);
    expect(incomeAfter).toBe(incomeBefore);
    expect(expenseAfter).toBe(expenseBefore);
  });

  it("does not spend pending or overdue amounts until they are settled", () => {
    snapshot();
    const before = accountBalance("main");
    const expense = transaction({ amount: 500, status: "PENDING" });
    mockDatabase.transactions.unshift(expense, transaction({ type: "INCOME", amount: 800, status: "PENDING" }), transaction({ amount: 10, status: "OVERDUE" }));
    expect(accountBalance("main")).toBe(before);
    expense.status = "PAID";
    expect(accountBalance("main")).toBe(before - 500);
  });

  it("sums decimal values in cents and restricts listed accounts to their owner", () => {
    snapshot();
    const before = accountBalance("main");
    mockDatabase.transactions.unshift(transaction({ type: "INCOME", amount: 0.1, status: "RECEIVED" }), transaction({ type: "INCOME", amount: 0.2, status: "RECEIVED" }));
    expect(accountBalance("main")).toBe(before + 0.3);
    const own = mockDatabase.accounts.filter((account) => account.userId === SEED_USER_IDS.joao);
    expect(accountsWithBalances(SEED_USER_IDS.joao).map((account) => account.id)).toEqual(own.map((account) => account.id));
  });
});
