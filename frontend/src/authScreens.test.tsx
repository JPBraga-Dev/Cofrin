import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { AuthProvider } from "./app/auth";

const mocks = vi.hoisted(() => {
  class MockApiError extends Error {
    constructor(public status: number, public code: string, message: string) { super(message); }
  }
  return {
    MockApiError,
    api: {
      authMe: vi.fn(), login: vi.fn(), register: vi.fn(), confirmEmail: vi.fn(), resendConfirmation: vi.fn(),
      usernameAvailability: vi.fn(), adoptSession: vi.fn(), logout: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn(),
      changePassword: vi.fn(), listSessions: vi.fn(), revokeOtherSessions: vi.fn(),
    },
  };
});
vi.mock("./app/api", () => ({ ApiError: mocks.MockApiError, api: mocks.api }));

const renderAt = (path: string) => render(<StrictMode><MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter></StrictMode>);

beforeEach(() => {
  for (const mock of Object.values(mocks.api)) mock.mockReset();
  mocks.api.authMe.mockRejectedValue(new mocks.MockApiError(401, "SESSION_EXPIRED", "Sessão expirada"));
});

describe("e-mail confirmation screens", () => {
  it("asks the new user to confirm the e-mail instead of entering the app", async () => {
    mocks.api.usernameAvailability.mockResolvedValue({ available: true });
    mocks.api.register.mockResolvedValue({ confirmationRequired: true, message: "Enviamos um link de confirmação para o seu e-mail." });
    mocks.api.resendConfirmation.mockResolvedValue({ message: "Link reenviado." });
    const user = userEvent.setup();
    renderAt("/register");
    await user.type(await screen.findByLabelText("Nome"), "Maria");
    await user.type(screen.getByLabelText("@username"), "maria.teste");
    await user.type(screen.getByLabelText("E-mail"), "maria@example.com");
    await user.type(screen.getByLabelText("Senha"), "uma frase senha segura");
    await user.type(screen.getByLabelText("Confirmar senha"), "uma frase senha segura");
    await waitFor(() => expect(screen.getByText("Disponível")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Criar conta" }));

    expect(await screen.findByRole("heading", { name: "Confirme seu e-mail" })).toBeInTheDocument();
    expect(screen.getByText("maria@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reenviar e-mail" }));
    expect(mocks.api.resendConfirmation).toHaveBeenCalledWith("maria@example.com");
    expect(await screen.findByText("Link reenviado.")).toBeInTheDocument();
  });

  it("offers to resend the confirmation when login is refused for an unconfirmed e-mail", async () => {
    mocks.api.login.mockRejectedValue(new mocks.MockApiError(403, "EMAIL_NOT_CONFIRMED", "Confirme seu e-mail antes de entrar."));
    mocks.api.resendConfirmation.mockResolvedValue({ message: "Link reenviado." });
    const user = userEvent.setup();
    renderAt("/login");
    await user.type(await screen.findByLabelText("E-mail"), "maria@example.com");
    await user.type(screen.getByLabelText("Senha"), "uma frase senha segura");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("Confirme seu e-mail antes de entrar.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reenviar e-mail de confirmação" }));
    expect(mocks.api.resendConfirmation).toHaveBeenCalledWith("maria@example.com");
  });

  it("spends the one-time confirmation link only once, even in StrictMode", async () => {
    mocks.api.confirmEmail.mockReturnValue(new Promise(() => undefined));
    renderAt("/auth/confirm?token_hash=abc123&type=email");
    await waitFor(() => expect(mocks.api.confirmEmail).toHaveBeenCalledTimes(1));
    expect(mocks.api.confirmEmail).toHaveBeenCalledWith("abc123", "email");
  });

  it("explains an expired confirmation link", async () => {
    mocks.api.confirmEmail.mockRejectedValue(new mocks.MockApiError(400, "CONFIRMATION_INVALID", "Este link de confirmação é inválido ou expirou."));
    renderAt("/auth/confirm?token_hash=abc123&type=email");
    expect(await screen.findByText("Este link de confirmação é inválido ou expirou.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para entrar" })).toBeInTheDocument();
  });

  it("confirms on the login screen that the password was reset", async () => {
    mocks.api.resetPassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderAt("/reset-password?token_hash=tokenhash123&type=recovery");
    await user.type(await screen.findByLabelText("Nova senha"), "nova frase senha segura");
    await user.type(screen.getByLabelText("Confirmar senha"), "nova frase senha segura");
    await user.click(screen.getByRole("button", { name: "Salvar nova senha" }));
    expect(mocks.api.resetPassword).toHaveBeenCalledWith({ token: "tokenhash123" }, "nova frase senha segura");
    expect(await screen.findByText("Senha redefinida. Entre com a nova senha.")).toBeInTheDocument();
  });

  it("signs in from Supabase's default confirmation link, which carries the session in the URL", async () => {
    mocks.api.adoptSession.mockReturnValue(new Promise(() => undefined));
    renderAt("/auth/confirm#access_token=acesso123&refresh_token=renova123&type=signup");
    await waitFor(() => expect(mocks.api.adoptSession).toHaveBeenCalledTimes(1));
    expect(mocks.api.adoptSession).toHaveBeenCalledWith("acesso123", "renova123");
    expect(mocks.api.confirmEmail).not.toHaveBeenCalled();
  });

  it("explains an expired default link instead of calling the API", async () => {
    renderAt("/auth/confirm#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid");
    expect(await screen.findByText("Este link é inválido ou expirou. Peça um novo.")).toBeInTheDocument();
    expect(mocks.api.adoptSession).not.toHaveBeenCalled(); expect(mocks.api.confirmEmail).not.toHaveBeenCalled();
  });

  it("resets the password with the recovery session from the default link", async () => {
    mocks.api.resetPassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderAt("/reset-password#access_token=recupera123&refresh_token=renova123&type=recovery");
    await user.type(await screen.findByLabelText("Nova senha"), "nova frase senha segura");
    await user.type(screen.getByLabelText("Confirmar senha"), "nova frase senha segura");
    await user.click(screen.getByRole("button", { name: "Salvar nova senha" }));
    expect(mocks.api.resetPassword).toHaveBeenCalledWith({ accessToken: "recupera123" }, "nova frase senha segura");
    expect(await screen.findByText("Senha redefinida. Entre com a nova senha.")).toBeInTheDocument();
  });
});
