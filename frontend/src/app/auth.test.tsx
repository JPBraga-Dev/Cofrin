import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./auth";

const mocks = vi.hoisted(() => {
  class MockApiError extends Error {
    constructor(public status: number, public code: string, message: string) { super(message); }
  }
  return { MockApiError, authMe: vi.fn(), adoptSession: vi.fn(), login: vi.fn() };
});
vi.mock("./api", () => ({
  ApiError: mocks.MockApiError,
  api: { authMe: mocks.authMe, adoptSession: mocks.adoptSession, login: mocks.login, register: vi.fn(), logout: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn(), changePassword: vi.fn(), listSessions: vi.fn(), revokeOtherSessions: vi.fn() },
}));

function Probe() {
  const { status, user, error, adoptSession } = useAuth();
  return <div><span>{status}</span><span>{user?.displayName}</span><span>{error}</span><button onClick={() => void adoptSession("acesso", "renova")}>adotar</button></div>;
}

describe("AuthProvider", () => {
  // A block body: returning the spy would make Vitest call it again as a teardown.
  beforeEach(() => { mocks.authMe.mockReset(); });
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

  it("keeps a sign-in that finishes while the initial session check is still in flight", async () => {
    let answerInitialCheck: (reason: unknown) => void = () => undefined;
    mocks.authMe.mockReturnValue(new Promise((_resolve, reject) => { answerInitialCheck = reject; }));
    mocks.adoptSession.mockResolvedValue({ displayName: "Maria" });
    render(<AuthProvider><Probe /></AuthProvider>);
    await act(async () => { screen.getByText("adotar").click(); });
    await waitFor(() => expect(screen.getByText("AUTHENTICATED")).toBeInTheDocument());
    // The check started before the cookie existed, so it answers 401 — after the sign-in.
    await act(async () => { answerInitialCheck(new mocks.MockApiError(401, "SESSION_EXPIRED", "Sessão expirada")); });
    expect(screen.getByText("AUTHENTICATED")).toBeInTheDocument();
    expect(screen.getByText("Maria")).toBeInTheDocument();
  });
});
