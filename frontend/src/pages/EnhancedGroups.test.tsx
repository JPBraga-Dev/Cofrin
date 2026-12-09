import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnhancedGroups } from "./EnhancedPages";

const mocks = vi.hoisted(() => ({
  createGroup: vi.fn(),
  friends: [] as { id: string; displayName: string; username: string }[],
}));

vi.mock("../app/data", () => ({
  useAppData: () => ({ groups: [], hidden: false, createGroup: mocks.createGroup, pending: { mutation: false }, friends: mocks.friends, profile: null }),
}));

function openGroupForm() {
  render(<MemoryRouter><EnhancedGroups /></MemoryRouter>);
  fireEvent.click(screen.getAllByRole("button", { name: "Criar grupo" })[0]);
  const drawer = screen.getByRole("dialog");
  fireEvent.change(within(drawer).getByPlaceholderText("Ex.: Viagem para Jericoacoara"), { target: { value: "Planejamento do grupo" } });
  return drawer;
}

describe("criação de grupos", () => {
  afterEach(cleanup);
  beforeEach(() => { mocks.createGroup.mockReset(); mocks.friends = []; });

  it("orienta adicionar amigos e bloqueia envio quando não há participantes", async () => {
    const drawer = openGroupForm();
    await waitFor(() => expect(within(drawer).getByText("Adicione pelo menos um amigo na área Social para criar um grupo.")).toBeVisible());
    expect(within(drawer).getByRole("button", { name: "Criar grupo" })).toBeDisabled();
    fireEvent.submit(drawer.querySelector("form")!);
    expect(mocks.createGroup).not.toHaveBeenCalled();
  });

  it("exige selecionar um amigo disponível antes de enviar", async () => {
    mocks.friends = [{ id: "amigo-1", displayName: "Lucas Costa", username: "lucas" }];
    const drawer = openGroupForm();
    const create = within(drawer).getByRole("button", { name: "Criar grupo" });
    await waitFor(() => expect(within(drawer).getByText("Adicione pelo menos um amigo aos participantes para criar o grupo.")).toBeVisible());
    expect(create).toBeDisabled();
    fireEvent.submit(drawer.querySelector("form")!);
    expect(mocks.createGroup).not.toHaveBeenCalled();
    fireEvent.click(within(drawer).getByRole("button", { name: /Lucas Costa/ }));
    expect(create).toBeEnabled();
  });

  it("mostra falha da API e preserva o formulário para tentar novamente", async () => {
    mocks.friends = [{ id: "amigo-1", displayName: "Lucas Costa", username: "lucas" }];
    mocks.createGroup.mockRejectedValueOnce(new Error("Não foi possível criar o grupo agora."));
    const drawer = openGroupForm();
    fireEvent.click(within(drawer).getByRole("button", { name: /Lucas Costa/ }));
    fireEvent.click(within(drawer).getByRole("button", { name: "Criar grupo" }));
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("Não foi possível criar o grupo agora.");
    expect(within(drawer).getByPlaceholderText("Ex.: Viagem para Jericoacoara")).toHaveValue("Planejamento do grupo");
    expect(mocks.createGroup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ participantUserIds: ["amigo-1"] }));
  });
});
