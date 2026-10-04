/**
 * The one CSV encoder in the app.
 *
 * Both exporters (the admin passport-batch email export and the shop pick-and-pack
 * list) quote for CSV *syntax* but neither of them, on its own, neutralises a
 * cell that Excel or Google Sheets would evaluate as a formula. `recipientName`
 * is free text from an unauthenticated tracking-token holder, so
 * `=cmd|'/c calc'!A1` reached an admin's spreadsheet verbatim; legacy Excel DDE
 * turns that into command execution. The guard therefore lives here, once, rather
 * than in whichever file happened to be written more carefully.
 */

/**
 * Excel/Sheets treat a cell as a formula when it starts with `=`, `+`, `-` or
 * `@`, optionally after whitespace, and a leading tab/CR is treated as the same
 * class of hazard. Quoting does not help: the spreadsheet strips the quotes and
 * evaluates the content anyway, so the fix is a leading apostrophe, which those
 * applications read as "this is text".
 */
const FORMULA_LEAD = /^(?:\s*[=+\-@]|[\t\r\n])/;

/**
 * Neutralise a leading formula trigger without otherwise altering the value.
 * Exported for callers that apply their own quoting policy (e.g. a list that
 * quotes every column) so the guard cannot be forgotten there either.
 */
export function csvGuard(value: string): string {
  return FORMULA_LEAD.test(value) ? `'${value}` : value;
}

/** RFC4180: wrap in double quotes and double any inner quote. */
function quote(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/**
 * Guard a value against formula injection, then quote it only where the CSV
 * syntax requires it (a comma, quote, or newline).
 */
export function csvCell(value: string): string {
  const guarded = csvGuard(value);
  return /[",\n\r]/.test(guarded) ? quote(guarded) : guarded;
}

export type CsvOptions = {
  /** Row separator. RFC4180 says CRLF; some callers keep the historical LF. */
  eol?: string;
  /** Quote every cell, not just the ones needing it (keeps columns aligned). */
  quoteAll?: boolean;
};

/** Encode a whole table. Rows are joined with `eol`, cells with a comma. */
export function toCsv(rows: string[][], { eol = "\r\n", quoteAll = false }: CsvOptions = {}): string {
  return rows
    .map((row) =>
      row
        .map((cell) => (quoteAll ? quote(csvGuard(cell)) : csvCell(cell)))
        .join(","),
    )
    .join(eol);
}
