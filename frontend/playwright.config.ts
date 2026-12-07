import { defineConfig, devices } from "@playwright/test";
const frontendPort = Number(process.env.E2E_PORT ?? 5173);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: `http://localhost:${frontendPort}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "npm run dev --workspace backend", cwd: "..", env: { NODE_ENV: "development", AUTH_PROVIDER: "local", SEED_DEMO_DATA: "true", DATA_SOURCE: "mock", DATABASE_FILE: "", ALLOWED_ORIGINS: `http://localhost:${frontendPort},http://127.0.0.1:${frontendPort}` }, url: "http://127.0.0.1:3001/api/health", reuseExistingServer: false },
    { command: `npm run dev --workspace frontend -- --host 127.0.0.1 --port ${frontendPort} --strictPort`, cwd: "..", url: `http://127.0.0.1:${frontendPort}`, reuseExistingServer: false },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }, { name: "mobile", use: { ...devices["Pixel 7"] } }],
});
