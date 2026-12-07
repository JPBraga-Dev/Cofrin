import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./auth";

const mocks = vi.hoisted(() => {
  class MockApiError extends Error {
    constructor(public status: number, public code: string, message: string) { super(message); }
  }
  return { MockApiError, authMe: vi.fn(), register: vi.fn() };
});
vi.mock("./api", () => ({
  ApiError: mocks.MockApiError,
  api: { authMe: mocks.authMe, login: vi.fn(), register: mocks.register, logout: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn(), changePassword: vi.fn(), listSessions: vi.fn(), revokeOtherSessions: vi.fn() },
}));

function Probe() { const { status, user, error } = useAuth(); return <div><span>{status}</span><span>{user?.displayName}</span><span>{error}</span></div>; }

describe("AuthProvider", () => {
  afterEach(cleanup);
  beforeEach(() => mocks.authMe.mockReset());
  it("does not turn a server failure into an unauthenticated session", async () => {
    mocks.authMe.mockRejectedValueOnce(new mocks.MockApiError(500, "INTERNAL_ERROR", "Servidor indisponível"));
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("ERROR")).toBeInTheDocument());
    expect(screen.queryByText("UNAUTHENTICATED")).not.toBeInTheDocument();
    expect(screen.getByText("Servidor indisponível")).toBeInTheDocument();
  });

  it("clears identity only after a real 401", async () => {
    mocks.authMe.mockRejectedValueOnce(new mocks.MockApiError(401, "SESSION_EXPIRED", "Sessão expirada"));
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("UNAUTHENTICATED")).toBeInTheDocument());
  });

  it("keeps email confirmation pending without authenticating or showing a profile", async () => {
    mocks.authMe.mockRejectedValueOnce(new mocks.MockApiError(401, "SESSION_EXPIRED", "Sessão expirada"));
    mocks.register.mockResolvedValueOnce({ confirmationRequired: true, message: "Confirme seu e-mail" });
    let register: ReturnType<typeof useAuth>["register"];
    function RegistrationProbe() { const auth = useAuth(); register = auth.register; return <Probe />; }
    render(<AuthProvider><RegistrationProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("UNAUTHENTICATED")).toBeInTheDocument());
    await act(async () => expect(await register!({ displayName: "Pessoa", username: "pessoa", email: "pessoa@example.com", password: "senha segura longa" })).toEqual({ confirmationRequired: true, message: "Confirme seu e-mail" }));
    expect(screen.getByText("UNAUTHENTICATED")).toBeInTheDocument();
    expect(screen.queryByText("AUTHENTICATED")).not.toBeInTheDocument();
  });
});
