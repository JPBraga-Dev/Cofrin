import assert from "node:assert/strict";

// Run only against a disposable API state and an explicitly provisioned test user.
// This script never creates users, sends emails or prints credentials/tokens.
const base = process.env.COFRIN_SMOKE_API ?? "http://127.0.0.1:3107/api";
const email = process.env.COFRIN_SMOKE_EMAIL;
const password = process.env.COFRIN_SMOKE_PASSWORD;
assert(email?.endsWith("@example.invalid") && password, "Provide an isolated smoke-test account.");

function browser() {
  const cookies = new Map();
  return async (path, method = "GET", data) => {
    const response = await fetch(`${base}${path}`, {
      method, redirect: "manual", signal: AbortSignal.timeout(15_000),
      headers: { Origin: process.env.PUBLIC_APP_ORIGIN ?? "http://localhost:5173", "Content-Type": "application/json", Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; ") },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      const index = pair.indexOf("=");
      const key = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) cookies.set(key, value); else cookies.delete(key);
      assert(cookie.includes("HttpOnly"), "Auth cookies must be HttpOnly.");
    }
    const json = response.status === 204 ? null : await response.json();
    return { status: response.status, json };
  };
}

const first = browser();
const second = browser();
assert.equal((await first("/auth/login", "POST", { email, password })).status, 403, "Shared Auth alone must not grant access.");
const registered = await first("/auth/register", "POST", { email, password, displayName: "Cofrin integration check", username: "cofrin_integration_check" });
assert.equal(registered.status, 201, JSON.stringify(registered.json));
const userId = registered.json.data.id;
assert.equal((await first("/auth/me")).json.data.id, userId);
assert.deepEqual((await first("/accounts")).json.data.map(({ balance }) => balance), [0]);
assert.equal((await first("/profile/me", "PATCH", { displayName: "Cofrin verified" })).status, 200);
assert.equal((await first("/auth/me")).json.data.displayName, "Cofrin verified");
assert.equal((await second("/auth/login", "POST", { email, password })).status, 200);
assert.equal((await first("/auth/sessions")).json.data.length, 2);
assert.equal((await first("/auth/sessions/others", "DELETE")).status, 204);
assert.equal((await second("/accounts")).status, 401, "Revoked session must remain blocked.");
assert.equal((await first("/auth/me")).status, 200);
assert.equal((await first("/auth/logout", "POST")).status, 204);
assert.equal((await first("/auth/me")).status, 401);
console.log("Supabase live check passed: enrollment, login, zero balance, persistent profile, two sessions, revocation and logout.");
