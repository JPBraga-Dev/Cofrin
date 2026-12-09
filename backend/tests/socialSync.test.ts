import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockDatabase } from "../src/data/mockDatabase.js";
import { SEED_USER_IDS } from "./fixtures/seedIds.js";
import { acceptRequest, directConversation, ensureGroupConversation, listConversations, listFriends, listMessages, listRequests, markRead, relationship, removeFriend, searchProfiles, sendMessage, sendRequest, setRequestStatus, updateOwnProfile } from "../src/services/socialService.js";
import { normalizeEmail, validateUsernameSyntax } from "../src/services/identityService.js";

const { joao, maria, lucas, ana } = SEED_USER_IDS;
let snapshot: typeof mockDatabase;
beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(mockDatabase).map((key) => [key, Reflect.get(mockDatabase, key)]))) as typeof mockDatabase;
});
afterEach(() => { Object.assign(mockDatabase, snapshot); vi.useRealTimers(); });

describe("profile identity and social synchronization", () => {
  it("normalizes identities and rejects reserved or invalid handles", () => {
    expect(normalizeEmail("  PERSON@EXAMPLE.COM ")).toBe("person@example.com");
    expect(validateUsernameSyntax(" @@Joao.Braga ")).toBe("joao.braga");
    for (const name of ["ab", "admin", "pessoa com espaço", "bad/slash", "a".repeat(31)]) expect(() => validateUsernameSyntax(name)).toThrow();
  });
  it("finds names without accents, excludes self and requires at least two characters", () => {
    expect(searchProfiles(lucas, "joao").map((p) => p.id)).toEqual([joao]);
    expect(searchProfiles(joao, "joao")).toEqual([]);
    expect(searchProfiles(joao, "a")).toEqual([]);
  });
  it("treats a trimmed @ query as handle-only search", () => {
    mockDatabase.profiles.find((p) => p.userId === maria)!.displayName = "Ana Pereira";
    expect(searchProfiles(joao, "  @ANA.R  ").map((p) => p.id)).toEqual([ana]);
  });
  it("updates profile text without copying display names into group membership", async () => {
    const updated = await updateOwnProfile(joao, { displayName: "João Pedro Braga", username: "joaobraga", bio: "  Texto de perfil  " });
    expect(updated.displayName).toBe("João Pedro Braga"); expect(updated.bio).toBe("Texto de perfil");
    expect(mockDatabase.groups[0].members[0]).not.toHaveProperty("name");
    await expect(updateOwnProfile(joao, { username: "maria" })).rejects.toThrow("Esse @ já está em uso.");
    expect(mockDatabase.profiles.find((p) => p.userId === joao)!.username).toBe("joaobraga");
  });
  it("moves an accepted request from requests to friends", () => {
    expect(listRequests(joao)).toHaveLength(1); acceptRequest(joao, "fr-maria-joao");
    expect(listRequests(joao)).toHaveLength(0); expect(listFriends(joao).some((p) => p.id === maria)).toBe(true);
    expect(relationship(maria, joao)).toBe("FRIENDS");
  });
  it("deduplicates requests and notifies only the receiver once", () => {
    const count = mockDatabase.notifications.length; const first = sendRequest(joao, ana);
    expect(sendRequest(joao, ana).id).toBe(first.id); expect(mockDatabase.notifications).toHaveLength(count + 1);
    expect(mockDatabase.notifications[0]).toMatchObject({ userId: ana, type: "FRIEND_REQUEST" });
    expect(relationship(joao, ana)).toBe("SENT"); expect(relationship(ana, joao)).toBe("RECEIVED");
  });
  it("accepts reciprocal pending requests and rejects self, missing profiles and outsider acceptance", () => {
    const count = mockDatabase.friendRequests.length;
    expect(sendRequest(joao, maria)).toMatchObject({ id: "fr-maria-joao", status: "ACCEPTED" });
    expect(mockDatabase.friendRequests).toHaveLength(count);
    expect(() => sendRequest(joao, joao)).toThrow(); expect(() => sendRequest(joao, "missing")).toThrow();
    expect(() => sendRequest(joao, lucas)).toThrow(); expect(() => acceptRequest(ana, "fr-maria-joao")).toThrow();
  });
  it("only permits the receiver to decline and the sender to cancel", () => {
    expect(() => setRequestStatus(maria, "fr-maria-joao", "DECLINED")).toThrow();
    expect(() => setRequestStatus(joao, "fr-maria-joao", "CANCELLED")).toThrow();
    expect(() => setRequestStatus(ana, "fr-maria-joao", "DECLINED")).toThrow();
    expect(setRequestStatus(joao, "fr-maria-joao", "DECLINED").status).toBe("DECLINED");
    const sent = sendRequest(joao, ana); expect(setRequestStatus(joao, sent.id, "CANCELLED").status).toBe("CANCELLED");
  });
  it("removes only the actor's friendship", () => {
    expect(() => removeFriend(ana, lucas)).toThrow(); removeFriend(joao, lucas);
    expect(listFriends(joao)).toEqual([]); expect(relationship(joao, lucas)).toBe("NONE");
  });
});

describe("private conversations and notifications", () => {
  it("reuses a direct conversation and blocks outsider reads, writes and receipts", () => {
    expect(directConversation(joao, lucas).id).toBe("c-direct-lucas");
    expect(directConversation(lucas, joao).id).toBe("c-direct-lucas");
    expect(() => directConversation(joao, ana)).toThrow();
    expect(() => listMessages(ana, "c-direct-lucas")).toThrow("Conversa não encontrada.");
    expect(() => sendMessage(ana, "c-direct-lucas", "não permitido")).toThrow("Conversa não encontrada.");
    expect(() => markRead(ana, "c-direct-lucas")).toThrow("Conversa não encontrada.");
    expect(listConversations(ana).some((c) => c.id === "c-direct-lucas")).toBe(false);
  });
  it("persists trimmed text and notifies only the other participant", () => {
    const count = mockDatabase.notifications.length; const message = sendMessage(joao, "c-direct-lucas", "  Texto de teste  ");
    expect(listMessages(lucas, "c-direct-lucas")).toContainEqual(message); expect(message.content).toBe("Texto de teste");
    expect(mockDatabase.notifications).toHaveLength(count + 1); expect(mockDatabase.notifications[0]).toMatchObject({ userId: lucas, type: "DIRECT_MESSAGE" });
    expect(() => sendMessage(joao, "c-direct-lucas", " ")).toThrow(); expect(() => sendMessage(joao, "c-direct-lucas", "x".repeat(2001))).toThrow();
  });
  it("counts unread incoming messages and clears them on read", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-08T20:00:00.000Z")); markRead(joao, "c-direct-lucas"); vi.advanceTimersByTime(10);
    sendMessage(lucas, "c-direct-lucas", "Mensagem nova");
    expect(listConversations(joao).find((c) => c.id === "c-direct-lucas")!.unreadCount).toBe(1);
    markRead(joao, "c-direct-lucas"); expect(listConversations(joao).find((c) => c.id === "c-direct-lucas")!.unreadCount).toBe(0);
  });
});

describe("group conversation membership", () => {
  it("adds active participants joining after the conversation was created", () => {
    const group = mockDatabase.groups.find((g) => g.id === "g1")!;
    group.members.push({ id: "new-ana", groupId: group.id, userId: ana, role: "MEMBER", expectedContribution: 0, joinedAt: new Date().toISOString(), status: "ACTIVE", balance: 0 });
    expect(ensureGroupConversation(group.id, ana).id).toBe("c-group-g1");
    expect(() => listMessages(ana, "c-group-g1")).not.toThrow(); expect(sendMessage(ana, "c-group-g1", "Cheguei ao grupo").senderId).toBe(ana);
  });
  it("denies removed participants despite stale conversation membership", () => {
    const group = mockDatabase.groups.find((g) => g.id === "g1")!; group.members.find((m) => m.userId === lucas)!.status = "REMOVED";
    expect(() => ensureGroupConversation(group.id, lucas)).toThrow();
    expect(() => listMessages(lucas, "c-group-g1")).toThrow("Conversa não encontrada.");
    expect(() => sendMessage(lucas, "c-group-g1", "Fora do grupo")).toThrow("Conversa não encontrada.");
    expect(() => markRead(lucas, "c-group-g1")).toThrow("Conversa não encontrada.");
    expect(listConversations(lucas).some((c) => c.id === "c-group-g1")).toBe(false);
  });
  it("does not notify inactive participants about new group messages", () => {
    const group = mockDatabase.groups.find((g) => g.id === "g1")!; group.members.find((m) => m.userId === lucas)!.status = "LEFT";
    const count = mockDatabase.notifications.filter((n) => n.userId === lucas).length;
    sendMessage(joao, "c-group-g1", "Somente aos participantes ativos");
    expect(mockDatabase.notifications.filter((n) => n.userId === lucas)).toHaveLength(count);
  });
});
