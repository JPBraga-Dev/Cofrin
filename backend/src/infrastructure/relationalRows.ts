import { relationalSchema } from "./relationalSchema.js";
import { domainTables, type DomainRows, type DomainTable } from "./domainCodec.js";
import type { DatabaseClient } from "./postgresDatabase.js";

export async function readRelationalRows(client: DatabaseClient): Promise<DomainRows> {
  const result = {} as DomainRows;
  // JSON is only the wire representation of a query result, never a persisted entity column.
  const projection = domainTables.map((table) => `'${table}',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from cofrin.${table} r)`).join(",");
  const loaded = await client.query(`select jsonb_build_object(${projection}) as records`);
  const records = loaded.rows[0]?.records as Record<DomainTable, Record<string, unknown>[]> | undefined;
  if (!records) throw new Error("Consulta relacional incompleta.");
  for (const table of domainTables) {
    const columns = relationalSchema[table];
    result[table] = records[table].map((row, position) => ({ id: String(row.id), position, data: Object.fromEntries([
      ["id", String(row.id)], ...columns.flatMap((field) => {
        let value = row[field.column];
        if (value === null || value === undefined) return [];
        if (field.kind === "money" || field.kind === "int" || field.kind === "decimal") {
          value = Number(value);
          if (field.kind === "money" && !Number.isSafeInteger(value)) throw new Error("Centavos inválidos no banco.");
        }
        if (value instanceof Date) value = field.kind === "date" ? value.toISOString().slice(0, 10) : value.toISOString();
        else if (field.kind === "time") value = new Date(String(value)).toISOString();
        return [[field.property + (field.kind === "money" ? "Cents" : ""), value]];
      }),
    ]) }));
  }
  return result;
}

export async function writeRelationalRows(client: DatabaseClient, previous: DomainRows, next: DomainRows) {
  const categories = new Set([...next.transactions, ...next.budgets].map((row) => String(row.data.categoryId)));
  for (const id of categories) await client.query("insert into cofrin.categories(id,name) values($1,$1) on conflict(id) do nothing", [id]);
  for (const table of [...domainTables].reverse()) {
    const ids = new Set(next[table].map((row) => row.id));
    const removed = previous[table].filter((row) => !ids.has(row.id)).map((row) => row.id);
    if (removed.length) await client.query(`delete from cofrin.${table} where id::text=any($1::text[])`, [removed]);
  }
  for (const table of domainTables) {
    const old = new Map(previous[table].map((row) => [row.id, JSON.stringify(row.data)]));
    for (const row of next[table]) {
      if (old.get(row.id) === JSON.stringify(row.data)) continue;
      const fields = relationalSchema[table];
      const columns = ["id", ...fields.map((field) => field.column)];
      const values = [row.id, ...fields.map((field) => row.data[field.property + (field.kind === "money" ? "Cents" : "")] ?? null)];
      await client.query(`insert into cofrin.${table}(${columns.join(",")}) values(${values.map((_, index) => `$${index + 1}`).join(",")}) on conflict(id) do update set ${fields.map((field) => `${field.column}=excluded.${field.column}`).join(",")}`, values);
    }
  }
}

export type { DomainTable };
