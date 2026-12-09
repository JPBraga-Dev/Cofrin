import { afterEach, describe, expect, it } from "vitest";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { accountBalance } from "../src/services/accountService.js";
import { transferAccountToPiggy, transferBetweenAccounts, transferPiggyToAccount } from "../src/services/transferService.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

const piggy = () => mockDatabase.piggyBanks.find((item) => item.id === "p1")!;
let transactionCount = 0;
let piggySnapshot: ReturnType<typeof piggy> | undefined;

function snapshot() {
  transactionCount = mockDatabase.transactions.length;
  const current = piggy();
  piggySnapshot = { ...current, movements: [...current.movements] };
}
afterEach(() => {
  if (piggySnapshot) Object.assign(piggy(), piggySnapshot);
  mockDatabase.transactions.splice(0, mockDatabase.transactions.length - transactionCount);
  piggySnapshot = undefined;
});

describe("internal piggy transfers", () => {
  it("preserves total money while moving an account balance into a piggy bank", () => {
    snapshot();
    const accountBefore = accountBalance("main");
    const piggyBefore = piggy().currentAmount;
    const totalBefore = accountBefore + piggyBefore;

    const result = transferAccountToPiggy(SEED_USER_IDS.joao, "p1", "main", 500);

    expect(result.transaction.type).toBe("TRANSFER");
    expect(accountBalance("main")).toBe(accountBefore - 500);
    expect(piggy().currentAmount).toBe(piggyBefore + 500);
    expect(accountBalance("main") + piggy().currentAmount).toBe(totalBefore);
  });

  it("rejects insufficient funds without a partial mutation", () => {
    snapshot();
    const accountBefore = accountBalance("main");
    const piggyBefore = piggy().currentAmount;
    const transactionBefore = mockDatabase.transactions.length;

    expect(() => transferAccountToPiggy(SEED_USER_IDS.joao, "p1", "main", accountBefore + 0.01)).toThrow("Saldo insuficiente");
    expect(accountBalance("main")).toBe(accountBefore);
    expect(piggy().currentAmount).toBe(piggyBefore);
    expect(mockDatabase.transactions).toHaveLength(transactionBefore);
  });

  it("preserves total money when returning money to an account", () => {
    snapshot();
    const accountBefore = accountBalance("wallet");
    const piggyBefore = piggy().currentAmount;
    const totalBefore = accountBefore + piggyBefore;

    transferPiggyToAccount(SEED_USER_IDS.joao, "p1", "wallet", 300);

    expect(accountBalance("wallet")).toBe(accountBefore + 300);
    expect(piggy().currentAmount).toBe(piggyBefore - 300);
    expect(accountBalance("wallet") + piggy().currentAmount).toBe(totalBefore);
  });

  it("rejects a positive value that rounds to zero cents without recording a transfer", () => {
    snapshot();
    const before = structuredClone({ piggy: piggy(), transactions: mockDatabase.transactions });
    expect(() => transferAccountToPiggy(SEED_USER_IDS.joao, "p1", "main", 0.001)).toThrow();
    expect(() => transferPiggyToAccount(SEED_USER_IDS.joao, "p1", "main", 0.001)).toThrow();
    expect(() => transferBetweenAccounts(SEED_USER_IDS.joao, "main", "wallet", 0.001)).toThrow();
    expect({ piggy: piggy(), transactions: mockDatabase.transactions }).toEqual(before);
  });

  it("moves exact cents between owned accounts and conserves total money", () => {
    snapshot();
    const main = accountBalance("main");
    const wallet = accountBalance("wallet");
    const transfer = transferBetweenAccounts(SEED_USER_IDS.joao, "main", "wallet", 0.1 + 0.2);
    expect(transfer.amount).toBe(0.3);
    expect(Math.round(accountBalance("main") * 100)).toBe(Math.round(main * 100) - 30);
    expect(Math.round(accountBalance("wallet") * 100)).toBe(Math.round(wallet * 100) + 30);
    expect(Math.round(accountBalance("main") * 100) + Math.round(accountBalance("wallet") * 100)).toBe(Math.round(main * 100) + Math.round(wallet * 100));
  });

  it("rejects foreign, identical and insufficient-fund account transfers without changing the ledger", () => {
    snapshot();
    const before = structuredClone(mockDatabase.transactions);
    expect(() => transferBetweenAccounts(SEED_USER_IDS.maria, "main", "wallet", 1)).toThrow("Conta não encontrada");
    expect(() => transferBetweenAccounts(SEED_USER_IDS.joao, "main", "main", 1)).toThrow("contas diferentes");
    expect(() => transferBetweenAccounts(SEED_USER_IDS.joao, "main", "wallet", accountBalance("main") + 0.01)).toThrow("Saldo insuficiente");
    expect(mockDatabase.transactions).toEqual(before);
  });

  it("rejects withdrawing more than the goal balance and access to another user's goal", () => {
    snapshot();
    const before = structuredClone({ piggy: piggy(), transactions: mockDatabase.transactions });
    expect(() => transferPiggyToAccount(SEED_USER_IDS.joao, "p1", "main", piggy().currentAmount + 0.01)).toThrow("Saldo insuficiente");
    expect(() => transferAccountToPiggy(SEED_USER_IDS.maria, "p1", "main", 1)).toThrow("Porquinho não encontrado");
    expect({ piggy: piggy(), transactions: mockDatabase.transactions }).toEqual(before);
  });
});
