import { expect, test } from "@playwright/test";

test("todas as áreas e detalhes carregam sem erro ou corte horizontal", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("joao@cofrin.app");
  await page.getByLabel("Senha", { exact: true }).fill("CofrinDemo2026!");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  for (const [route, heading] of [
    ["/dashboard", "Visão geral"],
    ["/transactions", "Lançamentos"],
    ["/calendar", "Calendário"],
    ["/cards", "Meus cartões"],
    ["/piggy-banks", "Porquinhos"],
    ["/groups", "Grupos"],
    ["/budgets", "Orçamentos"],
    ["/reports", "Relatórios"],
    ["/social", "Social"],
    ["/profile", "João Braga"],
    ["/u/lucas", "Lucas Costa"],
    ["/settings", "Configurações"],
  ] as const) {
    await test.step(route, async () => {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: "Não foi possível carregar seus dados" })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  }

  const piggies = await (await page.request.get("/api/piggy-banks")).json();
  const groups = await (await page.request.get("/api/groups")).json();
  const budgets = await (await page.request.get("/api/budgets")).json();
  expect(piggies.data.length).toBeGreaterThan(0);
  expect(groups.data.length).toBeGreaterThan(0);
  expect(budgets.data.length).toBeGreaterThan(0);
  for (const [route, heading] of [
    [`/piggy-banks/${piggies.data[0].id}`, piggies.data[0].name],
    [`/groups/${groups.data[0].id}`, groups.data[0].name],
    [`/budgets/${budgets.data[0].id}`, "Gastos deste orçamento"],
  ]) {
    await test.step(route, async () => {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  }

  await page.goto("/settings?tab=security");
  await expect(page.getByRole("tab", { name: "Segurança" })).toHaveAttribute("aria-selected", "true");
  for (const label of ["Senha atual", "Nova senha", "Confirmar nova senha"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute("type", "password");
  }
  expect(errors).toEqual([]);
});
