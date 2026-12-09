import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { AppState } from "../src/app/api";

const accountId = "38c5df58-a6d1-4478-a854-376968eabf85";
const cardId = "8932ec3f-72a3-4a97-8c86-046b27c97bb0";
const profile = { id: "user", displayName: "Pessoa do teste", username: "pessoateste", createdAt: "2026-12-09T12:00:00Z", updatedAt: "2026-12-09T12:00:00Z" };
const snapshot: AppState = {
  transactions: [
    { id: "income", userId: profile.id, description: "Receita do teste", type: "INCOME", nature: "PERSONAL", amount: 125.5, date: "2026-12-09", categoryId: "salary", accountId, paymentMethod: "PIX", status: "RECEIVED", recurrenceType: "SINGLE", createdAt: "", updatedAt: "" },
    { id: "expense", userId: profile.id, description: "Compra do teste", type: "EXPENSE", nature: "CREDIT_CARD", amount: 10, date: "2026-12-09", categoryId: "food", accountId: cardId, creditCardId: cardId, paymentMethod: "CREDIT", status: "PENDING", recurrenceType: "SINGLE", createdAt: "", updatedAt: "" },
  ],
  accounts: [{ id: accountId, name: "Conta principal real", balance: 125.5 }],
  cards: [{ id: cardId, userId: profile.id, name: "Cartão viagem real", brand: "Visa", lastFourDigits: "1234", limit: 1000, closingDay: 5, dueDay: 12, color: "carbon", isActive: true, createdAt: "", updatedAt: "" }],
  piggies: [], groups: [], budgets: [], notifications: [], profile, friends: [], friendRequests: [], conversations: [], preferences: { hidden: false, compact: false },
};

async function mockSnapshot(page: Page, failFirst = false) {
  const calls = { snapshots: 0, unexpected: [] as string[] };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return route.fulfill({ json: { data: profile } });
    if (path === "/api/app-state") {
      calls.snapshots++;
      if (failFirst && calls.snapshots === 1) return route.fulfill({ status: 503, json: { error: { code: "STORAGE_UNAVAILABLE", message: "Falha temporária no teste" } } });
      return route.fulfill({ json: { data: snapshot } });
    }
    calls.unexpected.push(path);
    return route.fulfill({ status: 501, json: { error: { message: "Endpoint inesperado no teste" } } });
  });
  return calls;
}

test("snapshot único preenche lançamentos e exporta nomes reais de contas e cartões", async ({ page }) => {
  const calls = await mockSnapshot(page);
  await page.goto("/transactions");
  await expect(page.getByRole("cell", { name: "Conta principal real", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Cartão viagem real", exact: true })).toBeVisible();
  expect(calls.snapshots).toBe(1);
  expect(calls.unexpected).toEqual([]);
  await page.goto("/reports");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar CSV", exact: true }).click()]);
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv).toContain("Conta principal real");
  expect(csv).toContain("Cartão viagem real");
  expect(csv).not.toContain(accountId);
  expect(csv).not.toContain(cardId);
  expect(calls.snapshots).toBe(2);
  expect(calls.unexpected).toEqual([]);
});

test("falha do snapshot mostra erro e uma nova tentativa recupera a tela", async ({ page }) => {
  const calls = await mockSnapshot(page, true);
  await page.goto("/transactions");
  await expect(page.getByRole("heading", { name: "Não foi possível carregar seus dados", exact: true })).toBeVisible();
  await expect(page.getByText("Falha temporária no teste", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Conta principal real", exact: true })).toBeVisible();
  expect(calls.snapshots).toBe(2);
  expect(calls.unexpected).toEqual([]);
});
