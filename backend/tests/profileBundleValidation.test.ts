import request from "supertest";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { database } from "../src/data/databaseContext.js";
import { resetRateLimitsForTests } from "../src/http/security.js";
import { resetAuthRateLimitsForTests } from "../src/services/authService.js";

const media = vi.hoisted(() => ({ saveAvatar: vi.fn(), saveCover: vi.fn(), deleteAvatar: vi.fn(), deleteCover: vi.fn() }));
vi.mock("../src/services/avatarStorage.js", () => ({ localProfileImageStorage: media }));

let snapshot: typeof database;
beforeEach(() => {
  snapshot = structuredClone(Object.fromEntries(Object.keys(database).map((key) => [key, Reflect.get(database, key)]))) as typeof database;
  resetRateLimitsForTests();
  resetAuthRateLimitsForTests();
  vi.clearAllMocks();
  media.saveAvatar.mockResolvedValue("11111111-1111-4111-8111-111111111111/1.webp");
  media.saveCover.mockResolvedValue("11111111-1111-4111-8111-111111111111/1.webp");
});
afterEach(() => Object.assign(database, snapshot));

describe("profile bundle crop validation", () => {
  it.each([["avatar", "{"], ["avatar", "null"], ["cover", "[]"], ["cover", "42"]])("rejects invalid %s crop data %s without changing the profile or uploading media", async (kind, crop) => {
    const client = request.agent(app);
    await client.post("/api/auth/login").send({ email: "joao@cofrin.app", password: "CofrinDemo2026!" }).expect(200);
    const previous = structuredClone(database.profiles[0]);
    const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#2168ef" } }).png().toBuffer();
    const result = await client.patch("/api/profile/me/bundle")
      .field("profile", JSON.stringify({ displayName: "Não deve salvar" }))
      .field(`${kind}Action`, "REPLACE")
      .field(`${kind}Crop`, crop)
      .attach(kind, image, { filename: `${kind}.png`, contentType: "image/png" });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe("PROFILE_CROP_INVALID");
    expect(database.profiles[0]).toEqual(previous);
    expect(media.saveAvatar).not.toHaveBeenCalled();
    expect(media.saveCover).not.toHaveBeenCalled();
  });

  it("honors numeric crop coordinates sent by the profile editor", async () => {
    const client = request.agent(app);
    await client.post("/api/auth/login").send({ email: "joao@cofrin.app", password: "CofrinDemo2026!" }).expect(200);
    const blue = await sharp({ create: { width: 100, height: 100, channels: 3, background: "#0000ff" } }).png().toBuffer();
    const source = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#ff0000" } })
      .composite([{ input: blue, left: 100, top: 0 }]).png().toBuffer();
    await client.patch("/api/profile/me/bundle")
      .field("profile", "{}")
      .field("avatarAction", "REPLACE")
      .field("avatarCrop", JSON.stringify({ zoom: 1, positionX: 0, positionY: 50 }))
      .attach("avatar", source, { filename: "avatar.png", contentType: "image/png" }).expect(200);
    const processed = media.saveAvatar.mock.calls[0][2] as Buffer;
    const stats = await sharp(processed).stats();
    expect(stats.channels[0].mean).toBeGreaterThan(245);
    expect(stats.channels[2].mean).toBeLessThan(10);
  });
});
