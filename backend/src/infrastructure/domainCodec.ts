import { emptyDatabase, type DatabaseState } from "../data/databaseContext.js";
import { fromCents, toCents } from "../core/money.js";
import type { Profile } from "../core/types.js";

export const domainTables = ["accounts", "credit_cards", "piggy_banks", "groups", "transactions", "budgets", "invoice_payments", "notifications", "friend_requests", "friendships", "conversations", "conversation_members", "messages", "audit_logs", "audit_attributes", "piggy_movements", "group_members", "group_contributions", "group_expenses", "group_expense_splits", "group_fund_movements", "settlements", "user_preferences"] as const;
export type DomainTable = typeof domainTables[number];
export type DomainRow = { id: string; position: number; data: Record<string, unknown> };
export type DomainRows = Record<DomainTable, DomainRow[]>;
const moneyFields = new Set(["amount", "initialBalance", "targetAmount", "currentAmount", "initialAmount", "initialFundAmount", "monthlyContribution", "expectedContribution", "balance", "limitAmount", "limit"]);
const jsonObject = (input: unknown): Record<string, unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Registro persistente inválido.");
  return input as Record<string, unknown>;
};
function encodeObject(input: Record<string, unknown>) {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (moneyFields.has(key)) {
      if (typeof value !== "number") throw new Error("Valor monetário inválido.");
      output[`${key}Cents`] = toCents(value);
    } else output[key] = value;
  }
  return output;
}
function decodeObject(input: unknown) {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(jsonObject(input))) {
    const original = key.endsWith("Cents") ? key.slice(0, -5) : "";
    if (moneyFields.has(original)) {
      if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error("Valor persistido em centavos inválido.");
      output[original] = fromCents(value);
    } else output[key] = value;
  }
  return output;
}

const collections = {
  accounts: "accounts", creditCards: "credit_cards", piggyBanks: "piggy_banks", groups: "groups",
  transactions: "transactions", budgets: "budgets", invoicePayments: "invoice_payments", notifications: "notifications",
  friendRequests: "friend_requests", friendships: "friendships", conversations: "conversations",
  conversationMembers: "conversation_members", messages: "messages", auditLogs: "audit_logs", preferences: "user_preferences",
} as const;

export function encodeDomain(state: DatabaseState): DomainRows {
  const output = Object.fromEntries(domainTables.map((table) => [table, []])) as unknown as DomainRows;
  const add = (table: DomainTable, value: Record<string, unknown>, rowId?: string) => {
    const id = rowId ?? String(value.id ?? "");
    if (!id || output[table].some((row) => row.id === id)) throw new Error("Identificador persistente ausente ou duplicado.");
    output[table].push({ id, position: output[table].length, data: encodeObject(value) });
  };
  for (const [collection, table] of Object.entries(collections)) {
    for (const original of state[collection as keyof typeof collections]) {
      const value = { ...original } as Record<string, unknown>;
      if (collection === "piggyBanks") {
        delete value.movements;
        const piggy = original as DatabaseState["piggyBanks"][number];
        const net = piggy.movements.reduce((sum, movement) => sum + (movement.type === "DEPOSIT" ? toCents(movement.amount) : -toCents(movement.amount)), 0);
        value.initialAmount = fromCents(toCents(piggy.currentAmount) - net);
        delete value.currentAmount;
      }
      if (collection === "groups") value.initialFundAmount ??= 0;
      if (collection === "groups") for (const key of ["members", "contributions", "expenses", "fundMovements", "settlements"]) delete value[key];
      if (collection === "budgets") delete value.currentAmount;
      if (collection === "invoicePayments") delete value.userId;
      if (collection === "auditLogs") {
        delete value.metadata;
        for (const [attribute, scalar] of Object.entries((original as DatabaseState["auditLogs"][number]).metadata ?? {})) {
          if (scalar !== null && !["string", "number", "boolean"].includes(typeof scalar)) throw new Error("Atributos de auditoria devem ser escalares.");
          add("audit_attributes", { auditId: value.id, attribute, value: String(scalar), valueType: scalar === null ? "null" : typeof scalar }, `${value.id}:${attribute}`);
        }
      }
      if (collection === "transactions" && value.paymentMethod === "CREDIT") { value.creditCardId ??= value.accountId; delete value.accountId; }
      if (collection === "conversationMembers") delete value.id;
      add(table, value, collection === "conversationMembers" ? `${value.conversationId}:${value.userId}` : undefined);
    }
  }
  for (const piggy of state.piggyBanks) for (const movement of piggy.movements) { const { userId: _userId, ...value } = movement; add("piggy_movements", value); }
  for (const group of state.groups) {
    for (const member of group.members) { const { balance: _balance, ...value } = member; add("group_members", value); }
    for (const contribution of group.contributions) add("group_contributions", { ...contribution });
    for (const expense of group.expenses) {
      const { splits, fundMovementId: _fundMovementId, ...value } = expense;
      add("group_expenses", value);
      for (const split of splits) add("group_expense_splits", { ...split });
    }
    for (const movement of group.fundMovements ?? []) { const { groupId: _groupId, ...value } = movement; add("group_fund_movements", value); }
    for (const settlement of group.settlements) { const id = settlement.id ?? `${group.id}:${settlement.fromUserId}:${settlement.toUserId}`; add("settlements", { ...settlement, id, groupId: group.id }, id); }
  }
  for (const table of domainTables) output[table].sort((a, b) => a.id.localeCompare(b.id)).forEach((row, position) => { row.position = position; });
  return output;
}

export function decodeDomain(rows: DomainRows, profiles: Profile[]): DatabaseState {
  const state = emptyDatabase();
  state.profiles = profiles;
  for (const [collection, table] of Object.entries(collections)) {
    if (!Array.isArray(rows[table])) throw new Error("Armazenamento persistente incompleto.");
    Reflect.set(state, collection, [...rows[table]].sort((a, b) => a.position - b.position).map((row) => decodeObject(row.data)));
  }
  const groups = new Map(state.groups.map((group) => { group.members = []; group.contributions = []; group.expenses = []; group.fundMovements = []; group.settlements = []; return [group.id, group]; }));
  const piggies = new Map(state.piggyBanks.map((piggy) => { piggy.movements = []; return [piggy.id, piggy]; }));
  const expenses = new Map<string, DatabaseState["groups"][number]["expenses"][number]>();
  for (const row of rows.piggy_movements) {
    const movement = decodeObject(row.data) as unknown as DatabaseState["piggyBanks"][number]["movements"][number];
    const piggy = piggies.get(movement.piggyBankId);
    if (!piggy) throw new Error("Movimento sem porquinho.");
    movement.userId = piggy.userId;
    piggy.movements.push(movement);
  }
  for (const [table, collection] of [["group_members", "members"], ["group_contributions", "contributions"], ["group_expenses", "expenses"], ["group_fund_movements", "fundMovements"], ["settlements", "settlements"]] as const) {
    for (const row of [...rows[table]].sort((a, b) => a.position - b.position)) {
      const value = decodeObject(row.data);
      if (table === "group_fund_movements") value.groupId = expenses.get(String(value.expenseId))?.groupId;
      if (table === "group_members") value.balance = 0;
      const group = groups.get(String(value.groupId));
      if (!group) throw new Error("Registro sem grupo.");
      (group[collection] as unknown[]).push(value);
      if (table === "group_expenses") { value.splits = []; expenses.set(String(value.id), value as unknown as typeof group.expenses[number]); }
    }
  }
  for (const row of rows.group_expense_splits) {
    const split = decodeObject(row.data) as unknown as DatabaseState["groups"][number]["expenses"][number]["splits"][number];
    const expense = expenses.get(split.expenseId);
    if (!expense) throw new Error("Divisão sem despesa.");
    expense.splits.push(split);
  }
  for (const piggy of state.piggyBanks) piggy.currentAmount = fromCents(piggy.movements.reduce((sum, movement) => sum + (movement.type === "DEPOSIT" ? toCents(movement.amount) : -toCents(movement.amount)), toCents(piggy.initialAmount ?? 0) as number));
  for (const transaction of state.transactions) if (transaction.paymentMethod === "CREDIT") transaction.accountId = transaction.creditCardId!;
  for (const payment of state.invoicePayments) payment.userId = state.creditCards.find((card) => card.id === payment.cardId)!.userId;
  for (const budget of state.budgets) budget.currentAmount = 0; // Calculated by the budget service, never stored twice.
  for (const group of state.groups) for (const expense of group.expenses) expense.fundMovementId = group.fundMovements?.find((movement) => movement.expenseId === expense.id)?.id;
  for (const row of rows.audit_attributes) {
    const attr = row.data;
    const log = state.auditLogs.find((item) => item.id === attr.auditId);
    if (!log) throw new Error("Atributo sem auditoria.");
    const value = attr.valueType === "null" ? null : attr.valueType === "number" ? Number(attr.value) : attr.valueType === "boolean" ? attr.value === "true" : String(attr.value);
    log.metadata ??= {}; log.metadata[String(attr.attribute)] = value;
  }
  return state;
}
