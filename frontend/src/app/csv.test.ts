import { describe, expect, it } from "vitest";
import { serializeCsv } from "./csv";

describe("CSV export", () => {
  it("preserves the Portuguese headers and numeric cells", () => {
    expect(serializeCsv([
      ["Data", "Descrição", "Tipo", "Categoria", "Conta", "Status", "Valor"],
      ["2026-12-09", "Mercado", "EXPENSE", "Alimentação", "Conta principal", "PAID", 125.5],
    ])).toBe("Data,Descrição,Tipo,Categoria,Conta,Status,Valor\r\n2026-12-09,Mercado,EXPENSE,Alimentação,Conta principal,PAID,125.5");
  });

  it("quotes commas, doubles embedded quotes and preserves multiline descriptions", () => {
    expect(serializeCsv([["Compras, mercado", 'Ele disse "pago"', "Linha 1\nLinha 2", "Retorno\rde carro"]]))
      .toBe('"Compras, mercado","Ele disse ""pago""","Linha 1\nLinha 2","Retorno\rde carro"');
  });

  it.each(["=1+1", "+SUM(A1:A2)", "-10+20", "@SUM(A1)", "  =1+1", "\t=1+1", "\r=1+1"])("exports formula-like user text as text: %j", (value) => {
    const escaped = value.includes("\r") ? `"'${value}"` : `'${value}`;
    expect(serializeCsv([[value]])).toBe(escaped);
  });

  it("keeps negative amounts numeric while protecting negative-looking user text", () => {
    expect(serializeCsv([[-25.5, "-25.5", 0, ""]])).toBe("-25.5,'-25.5,0,");
  });

  it("returns an empty file for no records", () => {
    expect(serializeCsv([])).toBe("");
  });
});
