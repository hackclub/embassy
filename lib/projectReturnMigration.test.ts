import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  changesRequestedData,
  staffReturnAuditAction,
  staffReturnNote,
} from "./projectReturnState";

const sql = readFileSync(
  new URL(
    "../prisma/migrations/20261215140000_repair_returned_submissions/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const statement = sql
  .split("\n")
  .filter((line) => !line.startsWith("--"))
  .join("\n");

describe("repair migration for returned projects", () => {
  it("updates only Submission rows", () => {
    expect(statement.match(/\bUPDATE\b/g)).toHaveLength(1);
    expect(statement).toMatch(/UPDATE "Submission"/);
    expect(statement).not.toMatch(/\b(DELETE|INSERT|DROP|ALTER)\b/);
  });

  it("selects drafts with a return audit row, old name or new, and nothing else", () => {
    const where = statement.slice(statement.indexOf("WHERE"));
    expect(where).toContain(`"status" = 'DRAFT'`);
    expect(where).toContain("'SUBMISSION_RETURNED_TO_DRAFT'");
    expect(where).toContain(`'${staffReturnAuditAction}'`);
    expect(where).toContain(`"AuditLog"."entityId" = "Submission"."id"`);
    expect(where.match(/'SUBMISSION_[A-Z_]+'/g)).toHaveLength(2);
  });

  it("is a no-op on a second run because the selected status is left", () => {
    expect(statement).toContain(`"status" = 'REJECTED'`);
    expect(statement).toContain(`WHERE "status" = 'DRAFT'`);
  });

  it("writes the same state as the live return", () => {
    const data = changesRequestedData(new Date());
    const set = statement.slice(
      statement.indexOf("SET"),
      statement.indexOf("WHERE"),
    );
    const columns = [...set.matchAll(/"(\w+)" = /g)].map((found) => found[1]);
    expect(columns.sort()).toEqual(Object.keys(data).sort());
    expect(set).toContain(staffReturnNote);
    expect(set).toContain(`"ariDecision" = 'changes'`);
    expect(set).toContain(`"ariPhase" = 'reviewed'`);
  });
});
