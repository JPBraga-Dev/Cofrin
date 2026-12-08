import { expect, test } from "@playwright/test";

test("cadastro aguarda confirmação de e-mail sem abrir o dashboard", async ({ page }) => {
  await page.route("**/api/auth/resend-confirmation", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { message: "Se houver um cadastro pendente, enviaremos outro link." } }) }));
  await page.route("**/api/auth/register", (route) => route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ data: { confirmationRequired: true, message: "Confira seu e-mail e abra o link neste navegador." } }) }));
  await page.goto("/register");
  await page.getByLabel("Nome", { exact: true }).fill("Pessoa de teste");
  await page.getByLabel("@username", { exact: true }).fill("cofrin.confirmation");
  await page.getByLabel("E-mail", { exact: true }).fill("confirmation@example.invalid");
  await page.getByLabel("Senha", { exact: true }).fill("uma frase senha segura");
  await page.getByLabel("Confirmar senha", { exact: true }).fill("uma frase senha segura");
  await expect(page.getByText("Disponível", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Confira seu e-mail");
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByLabel("Senha", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Reenviar confirmação", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("enviaremos outro link");
});

test("recuperação pede e-mail e permite definir a nova senha ao voltar do link", async ({ page }) => {
  await page.route("**/api/auth/forgot-password", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: { message: "Se existir uma conta com esse e-mail, enviaremos instruções." } }) }));
  await page.route("**/api/auth/reset-password", (route) => route.fulfill({ status: 204 }));
  await page.goto("/forgot-password");
  await page.getByLabel("E-mail", { exact: true }).fill("confirmation@example.invalid");
  await page.getByRole("button", { name: "Enviar instruções", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("enviaremos instruções");
  await page.goto("/reset-password");
  await page.getByLabel("Nova senha", { exact: true }).fill("uma nova frase senha segura");
  await page.getByLabel("Confirmar senha", { exact: true }).fill("uma nova frase senha segura");
  await page.getByRole("button", { name: "Salvar nova senha", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("link inválido orienta a solicitar outro no mesmo navegador", async ({ page }) => {
  await page.goto("/login?authError=AUTH_LINK_INVALID");
  await expect(page.getByRole("alert")).toContainText("navegador onde fez a solicitação");
});
