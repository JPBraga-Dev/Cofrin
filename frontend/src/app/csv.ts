export function serializeCsv(rows: readonly (readonly (string | number)[])[]) {
  const cell = (value: string | number) => {
    // Only user text is neutralized: actual negative amounts remain numeric cells.
    const text = typeof value === "string" && /^\s*[=+\-@]/.test(value) ? `'${value}` : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}
