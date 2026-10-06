const FORMULA_LEAD = /^(?:\s*[=+\-@]|[\t\r\n])/;

export function csvGuard(value: string): string {
  return FORMULA_LEAD.test(value) ? `'${value}` : value;
}

function quote(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function csvCell(value: string): string {
  const guarded = csvGuard(value);
  return /[",\n\r]/.test(guarded) ? quote(guarded) : guarded;
}

export type CsvOptions = {
  eol?: string;
  quoteAll?: boolean;
};

export function toCsv(rows: string[][], { eol = "\r\n", quoteAll = false }: CsvOptions = {}): string {
  return rows
    .map((row) =>
      row
        .map((cell) => (quoteAll ? quote(csvGuard(cell)) : csvCell(cell)))
        .join(","),
    )
    .join(eol);
}
