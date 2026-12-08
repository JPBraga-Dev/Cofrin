import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseState } from "./stateTypes.js";
export type { DatabaseState } from "./stateTypes.js";

export function emptyDatabase(): DatabaseState {
  return {
    transactions: [], accounts: [], piggyBanks: [], groups: [], budgets: [],
    creditCards: [], invoicePayments: [], notifications: [], profiles: [],
    friendRequests: [], friendships: [], conversations: [], conversationMembers: [],
    messages: [], users: [], sessions: [], passwordResetTokens: [], auditLogs: [], preferences: [],
  };
}

export const databaseContext = new AsyncLocalStorage<DatabaseState>();
export interface TransactionEffects {
  state: "pending" | "committed" | "rolledback";
  afterCommit: (() => void | Promise<void>)[];
  rollback: (() => void | Promise<void>)[];
}
export const transactionEffectsContext = new AsyncLocalStorage<TransactionEffects>();

const initialState = emptyDatabase();

/** Existing services access the state belonging to their own request. */
export const database = new Proxy(initialState, {
  get(target, key: keyof DatabaseState) {
    const state = databaseContext.getStore();
    if (!state && process.env.NODE_ENV !== "test") throw new Error("Dados só podem ser acessados em uma transação Supabase.");
    return (state ?? target)[key];
  },
  set(target, key: keyof DatabaseState, value) {
    const state = databaseContext.getStore();
    if (!state && process.env.NODE_ENV !== "test") throw new Error("Dados só podem ser alterados em uma transação Supabase.");
    Reflect.set(state ?? target, key, value);
    return true;
  },
});
