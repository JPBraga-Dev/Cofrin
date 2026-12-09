import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { accountBalance } from "../src/services/accountService.js";
import { addMonths, cardInvoices, installmentSchedule, invoiceCycle, invoiceReferenceForPurchase, payCardInvoice } from "../src/services/creditCardService.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

const card = () => mockDatabase.creditCards.find((item) => item.id === "card-main")!;
let transactionSnapshot = [...mockDatabase.transactions];
let paymentSnapshot = [...mockDatabase.invoicePayments];
let accountSnapshot = [...mockDatabase.accounts];

beforeEach(() => {
  transactionSnapshot = [...mockDatabase.transactions];
  paymentSnapshot = [...mockDatabase.invoicePayments];
  accountSnapshot = [...mockDatabase.accounts];
});
afterEach(() => {
  mockDatabase.transactions.splice(0, mockDatabase.transactions.length, ...transactionSnapshot);
  mockDatabase.invoicePayments.splice(0, mockDatabase.invoicePayments.length, ...paymentSnapshot);
  mockDatabase.accounts.splice(0, mockDatabase.accounts.length, ...accountSnapshot);
});

describe("credit card invoice cycle", () => {
  it("assigns purchases around closing day to the correct due month", () => {
    expect(invoiceReferenceForPurchase("2026-09-04", card())).toBe("2026-09");
    expect(invoiceReferenceForPurchase("2026-09-05", card())).toBe("2026-10");
    expect(invoiceCycle("2026-09", card())).toEqual({ closingDate: "2026-09-04", dueDate: "2026-09-11" });
  });

  it("splits installments in cents and assigns one invoice per month", () => {
    const schedule = installmentSchedule(100, 3, "2026-09-05", card());
    expect(schedule.map((item) => item.amount)).toEqual([33.34, 33.33, 33.33]);
    expect(schedule.reduce((total, item) => total + Math.round(item.amount * 100), 0)).toBe(10_000);
    expect(schedule.map((item) => item.invoiceReference)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("keeps month-end installments in consecutive invoices and clamps leap days", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-31", 1)).toBe("2027-01-31");
    const schedule = installmentSchedule(100, 3, "2026-01-31", card());
    expect(schedule.map((item) => item.date)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(schedule.map((item) => item.invoiceReference)).toEqual(["2026-02", "2026-03", "2026-04"]);
  });

  it("does not create zero-value installments or invalid schedules", () => {
    expect(() => installmentSchedule(0.01, 2, "2026-01-31", card())).toThrow();
    expect(() => installmentSchedule(100, 0, "2026-01-31", card())).toThrow();
    expect(() => installmentSchedule(100, 2.5, "2026-01-31", card())).toThrow();
    expect(() => installmentSchedule(100, 61, "2026-01-31", card())).toThrow();
  });

  it("clamps closing and due dates in February and handles next-year invoices", () => {
    expect(invoiceCycle("2028-02", { closingDay: 30, dueDay: 31 })).toEqual({ closingDate: "2028-02-29", dueDate: "2028-02-29" });
    expect(invoiceReferenceForPurchase("2026-12-31", { closingDay: 20, dueDay: 5 })).toBe("2027-02");
    expect(invoiceCycle("2027-02", { closingDay: 20, dueDay: 5 })).toEqual({ closingDate: "2027-01-20", dueDate: "2027-02-05" });
  });

  it("rejects payments without a positive cent amount without mutating the ledger", () => {
    const invoice = cardInvoices(card()).invoices.find((item) => item.remainingAmount > 0)!;
    const transactionsBefore = mockDatabase.transactions.length;
    const paymentsBefore = mockDatabase.invoicePayments.length;
    const balanceBefore = accountBalance("main");
    for (const amount of [0, -1, 0.001])
      expect(() => payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main", amount)).toThrow();
    expect(mockDatabase.transactions).toHaveLength(transactionsBefore);
    expect(mockDatabase.invoicePayments).toHaveLength(paymentsBefore);
    expect(accountBalance("main")).toBe(balanceBefore);
  });

  it("enforces card and payment-account ownership and caps partial payments", () => {
    const invoice = cardInvoices(card()).invoices.find((item) => item.remainingAmount > 0)!;
    expect(() => payCardInvoice(SEED_USER_IDS.maria, card().id, invoice.referenceMonth, "main", 1)).toThrow("Cartão não encontrado");
    const foreignAccount = { ...mockDatabase.accounts[0], id: "foreign-invoice-account", userId: SEED_USER_IDS.maria };
    mockDatabase.accounts.push(foreignAccount);
    expect(() => payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, foreignAccount.id, 1)).toThrow("Conta não encontrada");
    expect(() => payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main", invoice.remainingAmount + 0.01)).toThrow("superar");
    const paid = payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main", 1);
    expect(paid.invoice.paidAmount).toBe(1);
    expect(paid.invoice.remainingAmount).toBe(Math.round((invoice.remainingAmount - 1) * 100) / 100);
  });

  it("moves an invoice through open, closed, overdue and paid states", () => {
    const purchase = { ...mockDatabase.transactions.find((item) => item.accountId === card().id)!, id: "invoice-status-test", amount: 25, date: "2026-09-03", invoiceReference: "2026-09" };
    const view = (today: string) => cardInvoices(card(), [purchase], [], today).invoices[0];
    expect(view("2026-09-04").status).toBe("OPEN");
    expect(view("2026-09-05").status).toBe("CLOSED");
    expect(view("2026-09-11").status).toBe("CLOSED");
    expect(view("2026-09-12").status).toBe("OVERDUE");
    const paid = cardInvoices(card(), [purchase], [{ id: "status-payment", userId: card().userId, cardId: card().id, referenceMonth: "2026-09", amount: 25, accountId: "main", date: "2026-09-04", transactionId: "status-transfer", createdAt: "2026-09-04T12:00:00Z" }], "2026-09-12");
    expect(paid.invoices[0]).toMatchObject({ status: "PAID", paidAmount: 25, remainingAmount: 0 });
    expect(paid.usedLimit).toBe(0);
    expect(paid.availableLimit).toBe(card().limit);
  });

  it("rejects insufficient account balance and repeated full payment", () => {
    const invoice = cardInvoices(card()).invoices.find((item) => item.remainingAmount > 0)!;
    const emptyAccount = { ...mockDatabase.accounts[0], id: "empty-invoice-account", initialBalance: 0 };
    mockDatabase.accounts.push(emptyAccount);
    expect(() => payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, emptyAccount.id, 0.01)).toThrow("Saldo insuficiente");
    payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main");
    const paymentsAfter = mockDatabase.invoicePayments.length;
    expect(() => payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main")).toThrow("saldo pendente");
    expect(mockDatabase.invoicePayments).toHaveLength(paymentsAfter);
  });

  it("pays an invoice as a transfer and never duplicates the expense", () => {
    const expensesBefore = mockDatabase.transactions.filter((item) => item.type === "EXPENSE").length;
    const balanceBefore = accountBalance("main");
    const invoice = cardInvoices(card(), mockDatabase.transactions, mockDatabase.invoicePayments, "2026-09-04").currentInvoice!;
    const result = payCardInvoice(SEED_USER_IDS.joao, card().id, invoice.referenceMonth, "main", invoice.remainingAmount, "2026-09-04");

    expect(result.transaction).toMatchObject({ type: "TRANSFER", destinationCreditCardId: card().id, invoiceReference: invoice.referenceMonth });
    expect(mockDatabase.transactions.filter((item) => item.type === "EXPENSE")).toHaveLength(expensesBefore);
    expect(accountBalance("main")).toBe(Math.round((balanceBefore - invoice.remainingAmount) * 100) / 100);
    expect(result.invoice.status).toBe("PAID");
    expect(result.invoice.remainingAmount).toBe(0);
  });
});
