import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppDataProvider, useAppData } from "./data";
import type { AppState } from "./api";

const mocks = vi.hoisted(() => ({ getAppState: vi.fn(), refreshIdentity: vi.fn(), updateMyProfile: vi.fn() }));
vi.mock("./api", () => ({ api: { getAppState: mocks.getAppState, updateMyProfile: mocks.updateMyProfile } }));
vi.mock("./auth", () => ({ useAuth: () => ({ refreshIdentity: mocks.refreshIdentity }) }));

const profile = { id: "user", displayName: "Pessoa", username: "pessoa", createdAt: "", updatedAt: "" };
const snapshot = (name = "Conta real"): AppState => ({
  transactions: [], accounts: [{ id: "uuid-account", name, balance: 125.5 }], piggies: [], groups: [],
  budgets: [], cards: [], notifications: [], profile, friends: [], friendRequests: [], conversations: [],
  preferences: { hidden: false, compact: true },
});
function Probe() {
  const state = useAppData();
  return <><pre data-testid="state">{JSON.stringify({ loading: state.loading, error: state.error, statuses: state.resourceStatus, accounts: state.accounts, hidden: state.hidden, compact: state.compact })}</pre>
    <button onClick={() => void state.refresh()}>Atualizar</button>
    <button onClick={() => void state.updateProfile({ displayName: "Pessoa nova" })}>Editar perfil</button></>;
}
const state = () => JSON.parse(screen.getByTestId("state").textContent!);

describe("AppDataProvider snapshot", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(cleanup);

  it("loads one coherent snapshot even when StrictMode repeats the initial effect", async () => {
    let resolve!: (value: AppState) => void;
    mocks.getAppState.mockReturnValue(new Promise<AppState>((done) => { resolve = done; }));
    render(<StrictMode><AppDataProvider><Probe /></AppDataProvider></StrictMode>);
    expect(mocks.getAppState).toHaveBeenCalledTimes(1);
    expect(Object.values(state().statuses).every((value) => (value as { status: string }).status === "loading")).toBe(true);
    await act(async () => resolve(snapshot()));
    await waitFor(() => expect(state().loading).toBe(false));
    expect(state().accounts).toEqual(snapshot().accounts);
    expect(state()).toMatchObject({ hidden: false, compact: true, error: null });
    expect(Object.values(state().statuses).every((value) => (value as { status: string }).status === "ready")).toBe(true);
  });

  it("marks every resource as failed and recovers them together after retry", async () => {
    mocks.getAppState.mockRejectedValueOnce(new Error("Supabase indisponível")).mockResolvedValueOnce(snapshot());
    render(<AppDataProvider><Probe /></AppDataProvider>);
    await waitFor(() => expect(state().error).toBe("Supabase indisponível"));
    expect(Object.values(state().statuses).every((value) => (value as { status: string }).status === "error")).toBe(true);
    fireEvent.click(screen.getByText("Atualizar"));
    await waitFor(() => expect(state().error).toBeNull());
    expect(Object.values(state().statuses).every((value) => (value as { status: string }).status === "ready")).toBe(true);
    expect(mocks.getAppState).toHaveBeenCalledTimes(2);
  });

  it("refreshes social changes through the same snapshot instead of five separate requests", async () => {
    mocks.getAppState.mockResolvedValueOnce(snapshot()).mockResolvedValueOnce(snapshot("Conta atualizada"));
    mocks.updateMyProfile.mockResolvedValue(profile);
    render(<AppDataProvider><Probe /></AppDataProvider>);
    await waitFor(() => expect(state().loading).toBe(false));
    fireEvent.click(screen.getByText("Editar perfil"));
    await waitFor(() => expect(state().accounts[0].name).toBe("Conta atualizada"));
    expect(mocks.getAppState).toHaveBeenCalledTimes(2);
    expect(mocks.refreshIdentity).toHaveBeenCalledTimes(1);
  });
});
