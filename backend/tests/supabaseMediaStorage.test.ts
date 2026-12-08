import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transactionEffectsContext, type TransactionEffects } from "../src/data/databaseContext.js";
import { publicSupabaseMediaUrl, supabaseProfileImageStorage } from "../src/services/supabaseMediaStorage.js";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn() }));
vi.mock("../src/infrastructure/supabaseClient.js", () => ({ requestSupabase: () => ({ storage: { from: () => mocks } }) }));
const owner = "39f30f2e-bfb7-426c-b271-6b291b890529";
beforeEach(() => { vi.clearAllMocks(); mocks.upload.mockResolvedValue({ error: null }); mocks.remove.mockResolvedValue({ error: null }); vi.stubEnv("SUPABASE_URL", "https://example.supabase.co"); });
afterEach(() => vi.unstubAllEnvs());

describe("Supabase profile media", () => {
  it("uploads only reencoded WebP under the owner path and cleans it after rollback", async () => {
    const effects: TransactionEffects = { state: "pending", rollback: [], afterCommit: [] };
    const path = await transactionEffectsContext.run(effects, () => supabaseProfileImageStorage.saveAvatar(owner, 2, Buffer.from("processed-webp")));
    expect(path).toMatch(new RegExp(`^${owner}/2-[a-f0-9-]+\\.webp$`));
    expect(mocks.upload).toHaveBeenCalledWith(`avatars/${path}`, expect.any(Buffer), expect.objectContaining({ contentType: "image/webp", upsert: false }));
    expect(mocks.remove).not.toHaveBeenCalled();
    effects.state = "rolledback";
    for (const undo of effects.rollback) await undo();
    expect(mocks.remove).toHaveBeenCalledWith([`avatars/${path}`]);
  });
  it("retains the old image until the profile transaction commits", async () => {
    const effects: TransactionEffects = { state: "pending", rollback: [], afterCommit: [] };
    await transactionEffectsContext.run(effects, () => supabaseProfileImageStorage.deleteCover(`${owner}/1.webp`));
    expect(mocks.remove).not.toHaveBeenCalled();
    effects.state = "committed";
    for (const cleanup of effects.afterCommit) await cleanup();
    expect(mocks.remove).toHaveBeenCalledWith([`covers/${owner}/1.webp`]);
  });
  it("rejects storage failure and never produces a success path", async () => {
    mocks.upload.mockResolvedValue({ error: { message: "unavailable" } });
    await expect(supabaseProfileImageStorage.saveAvatar(owner, 1, Buffer.from("processed"))).rejects.toMatchObject({ status: 503, code: "MEDIA_STORAGE_UNAVAILABLE" });
  });
  it("does not issue deletes for a path outside the profile media convention", async () => {
    await expect(supabaseProfileImageStorage.deleteAvatar("../../other-system/file.webp")).rejects.toMatchObject({ code: "MEDIA_PATH_INVALID" });
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("returns a public image URL without an auth token", () => {
    expect(publicSupabaseMediaUrl("avatars", `${owner}/1.webp`)).toBe(`https://example.supabase.co/storage/v1/object/public/cofrin-media/avatars/${owner}/1.webp`);
  });
});
