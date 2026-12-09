import { defineConfig, devices } from "@playwright/test";
const frontendPort = Number(process.env.E2E_PORT ?? 5173);
const backendPort = Number(process.env.E2E_API_PORT ?? 3001);
const remoteBaseUrl = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: remoteBaseUrl ?? `http://localhost:${frontendPort}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: remoteBaseUrl ? undefined : [
    { command: "npm exec --workspace backend -- tsx tests/server.ts", cwd: "..", env: { PORT: String(backendPort), NODE_ENV: "test", AUTH_PROVIDER: "local", MEDIA_PROVIDER: "local", ALLOWED_ORIGINS: `http://localhost:${frontendPort},http://127.0.0.1:${frontendPort}` }, url: `http://127.0.0.1:${backendPort}/api/health`, reuseExistingServer: false },
    { command: `npm run dev --workspace frontend -- --host 127.0.0.1 --port ${frontendPort} --strictPort`, cwd: "..", env: { DEV_API_TARGET: `http://127.0.0.1:${backendPort}` }, url: `http://127.0.0.1:${frontendPort}`, reuseExistingServer: false },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }, { name: "mobile", use: { ...devices["Pixel 7"] } }],
});
