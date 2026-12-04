import { AsyncLocalStorage } from "node:async_hooks";
import type { demoDatabase } from "./demoSeed.js";

export type DatabaseState = typeof demoDatabase;

export function emptyDatabase(): DatabaseState {
  return {
    transactions: [], accounts: [], piggyBanks: [], groups: [], budgets: [],
    creditCards: [], invoicePayments: [], notifications: [], profiles: [],
    friendRequests: [], friendships: [], conversations: [], conversationMembers: [],
    messages: [], users: [], sessions: [], passwordResetTokens: [], auditLogs: [],
  };
}

export const databaseContext = new AsyncLocalStorage<DatabaseState>();
export interface TransactionEffects {
  state: "pending" | "committed" | "rolledback";
  afterCommit: (() => void)[];
  rollback: (() => void)[];
}
export const transactionEffectsContext = new AsyncLocalStorage<TransactionEffects>();

const demoRequested = process.env.SEED_DEMO_DATA === "true";
if (demoRequested && process.env.NODE_ENV === "production") {
  throw new Error("Dados de demonstração não podem ser habilitados em produção.");
}
const initialState = process.env.NODE_ENV === "test" || demoRequested
  ? structuredClone((await import("./demoSeed.js")).demoDatabase)
  : emptyDatabase();

/** Existing services access the state belonging to their own request. */
export const database = new Proxy(initialState, {
  get(target, key: keyof DatabaseState) {
    return (databaseContext.getStore() ?? target)[key];
  },
  set(target, key: keyof DatabaseState, value) {
    Reflect.set(databaseContext.getStore() ?? target, key, value);
    return true;
  },
});
