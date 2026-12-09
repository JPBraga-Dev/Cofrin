import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";

afterEach(() => vi.unstubAllEnvs());

describe("production requests rejected before opening a database transaction", () => {
  it.each(["post", "options"] as const)("returns a CORS denial for a forged-origin %s instead of throwing while auditing", async (method) => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await request(app)[method]("/api/auth/login").set("Origin", "https://untrusted.example.invalid");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ORIGIN_FORBIDDEN");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
