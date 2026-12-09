import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { database } from "../src/data/databaseContext.js";
import { resetRateLimitsForTests } from "../src/http/security.js";
import { resetAuthRateLimitsForTests } from "../src/services/authService.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";

let snapshot: typeof database;
beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(database).map((key) => [key, Reflect.get(database, key)]))) as typeof database;
  resetRateLimitsForTests();
  resetAuthRateLimitsForTests();
});
afterEach(() => Object.assign(database, snapshot));

const endpoints = {
  transactions: "transactions", accounts: "accounts", piggies: "piggy-banks", groups: "groups",
  budgets: "budgets", cards: "credit-cards", notifications: "notifications", profile: "profile/me",
  friends: "friends", friendRequests: "friend-requests", conversations: "conversations", preferences: "preferences",
};
const login = async (email = "joao@cofrin.app") => {
  const agent = request.agent(app);
  const response = await agent.post("/api/auth/login").send({ email, password: "CofrinDemo2026!" });
  expect(response.status).toBe(200);
  return agent;
};

describe("authenticated application snapshot", () => {
  it("requires a valid session", async () => {
    const response = await request(app).get("/api/app-state");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("SESSION_EXPIRED");
    expect(response.body).not.toHaveProperty("data");
  });

  it("matches every individual resource including balances, derived budgets and private identity", async () => {
    const agent = await login();
    const patched = await agent.patch("/api/preferences").send({ hidden: true, compact: true });
    expect(patched.status).toBe(200);
    const response = await agent.get("/api/app-state");
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(response.body.data).sort()).toEqual(Object.keys(endpoints).sort());
    for (const [key, endpoint] of Object.entries(endpoints)) {
      const individual = await agent.get(`/api/${endpoint}`);
      expect(individual.status, endpoint).toBe(200);
      expect(response.body.data[key], endpoint).toEqual(individual.body.data);
    }
    expect(response.body.data.preferences).toEqual({ hidden: true, compact: true });
    expect(response.body.data.profile.email).toBe("joao@cofrin.app");
    expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|tokenHash|resetTokenHash/);
  });

  it("keeps two accounts' private resources isolated and returns default preferences", async () => {
    const joao = await login();
    const other = request.agent(app);
    const registered = await other.post("/api/auth/register").send({ displayName: "Segunda pessoa", username: "appstate.other", email: "appstate.other@example.com", password: "senha isolada de teste" });
    expect(registered.status).toBe(201);
    const [first, second] = await Promise.all([joao.get("/api/app-state"), other.get("/api/app-state")]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    for (const [response, userId] of [[first, SEED_USER_IDS.joao], [second, registered.body.data.id]] as const) {
      expect(response.body.data.profile.id).toBe(userId);
      expect(response.body.data.preferences).toEqual({ hidden: false, compact: false });
      for (const key of ["transactions", "piggies", "budgets", "cards", "notifications"]) {
        expect(response.body.data[key].every((item: { userId: string }) => item.userId === userId), key).toBe(true);
      }
      const ownAccountIds = database.accounts.filter((item) => item.userId === userId).map((item) => item.id);
      expect(response.body.data.accounts.map((item: { id: string }) => item.id)).toEqual(ownAccountIds);
      expect(response.body.data.groups.every((group: { members: { userId: string; status: string }[] }) => group.members.some((member) => member.userId === userId && member.status === "ACTIVE"))).toBe(true);
      expect(response.body.data.conversations.every((item: { memberIds: string[] }) => item.memberIds.includes(userId))).toBe(true);
    }
    expect(first.body.data.transactions.length).toBeGreaterThan(0);
    expect(second.body.data.transactions).toEqual([]);
    expect(first.body.data.profile.email).not.toBe(second.body.data.profile.email);
  });

  it("synchronizes group conversation members without marking messages as read", async () => {
    const agent = await login();
    const group = database.groups.find((item) => item.id === "g1")!;
    group.members.find((member) => member.userId === SEED_USER_IDS.lucas)!.status = "REMOVED";
    group.members.push({ id: "app-state-ana", groupId: group.id, userId: SEED_USER_IDS.ana, role: "MEMBER", expectedContribution: 0, joinedAt: "2026-12-09T12:00:00.000Z", status: "ACTIVE", balance: 0 });
    const meBefore = structuredClone(database.conversationMembers.find((member) => member.conversationId === "c-group-g1" && member.userId === SEED_USER_IDS.joao));
    const response = await agent.get("/api/app-state");
    expect(response.status).toBe(200);
    const conversation = response.body.data.conversations.find((item: { id: string }) => item.id === "c-group-g1");
    expect(conversation.memberIds).toContain(SEED_USER_IDS.ana);
    expect(conversation.memberIds).not.toContain(SEED_USER_IDS.lucas);
    expect(database.conversationMembers.find((member) => member.conversationId === "c-group-g1" && member.userId === SEED_USER_IDS.joao)).toEqual(meBefore);
    const repeated = await agent.get("/api/app-state");
    expect(repeated.body.data.conversations).toEqual(response.body.data.conversations);
  });
});
