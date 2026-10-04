import { describe, expect, it } from "bun:test";
import { csvCell, csvGuard, toCsv } from "./csv";

describe("csvCell", () => {
  // The bug this guards: quoting for CSV *syntax* does not stop Excel evaluating
  // a formula, so `=cmd|'/c calc'!A1` from a recipient name reached an admin's
  // spreadsheet intact and legacy Excel DDE turned it into command execution.
  it("neutralises every leading formula trigger", () => {
    for (const raw of [
      "=1+1",
      "+1+1",
      "-1+1",
      "@SUM(A1)",
      " =1+1",
      "\t=1+1",
      "=cmd|'/c calc'!A1",
    ]) {
      expect(csvCell(raw)).toBe(`'${raw}`);
    }
    // A leading CR forces the quotes, so the apostrophe lands inside the field.
    expect(csvCell("\r=1+1")).toBe(`"'${"\r=1+1"}"`);
  });

  it("leaves ordinary values untouched", () => {
    expect(csvCell("ada@example.com")).toBe("ada@example.com");
    expect(csvCell("Ada Lovelace")).toBe("Ada Lovelace");
    expect(csvCell("SW1A 1AA")).toBe("SW1A 1AA");
    expect(csvCell("")).toBe("");
  });

  it("applies RFC4180 quoting only where the syntax needs it", () => {
    expect(csvCell("Lovelace, Ada")).toBe('"Lovelace, Ada"');
    expect(csvCell('Ada "Countess"')).toBe('"Ada ""Countess"""');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    // Guarded first, then quoted: the apostrophe has to be inside the field.
    expect(csvCell("=1,2")).toBe(`"'=1,2"`);
  });
});

describe("csvGuard", () => {
  it("prefixes without quoting, for callers that quote every column", () => {
    expect(csvGuard("=1+1")).toBe("'=1+1");
    expect(csvGuard("plain")).toBe("plain");
  });
});

describe("toCsv", () => {
  const rows = [
    ["email", "name", "order_id", "state"],
    ["ada@example.com", "=1+1", "ord_1", "PAID"],
  ];

  it("keeps column order and guards every cell", () => {
    expect(toCsv(rows, { eol: "\n" })).toBe(
      "email,name,order_id,state\nada@example.com,'=1+1,ord_1,PAID",
    );
  });

  it("quotes every column when the caller needs aligned fields", () => {
    expect(toCsv(rows, { quoteAll: true })).toBe(
      '"email","name","order_id","state"\r\n' +
        '"ada@example.com","\'=1+1","ord_1","PAID"',
    );
  });
});
