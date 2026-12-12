import type { Person } from "../../person";
import { peopleById, unknownPerson } from "../shared/people";
import { scrubText, scrubValue } from "./scrub";

export interface AuditRow {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actor: string;
  actorType: string;
  beforeValue: unknown;
  afterValue: unknown;
  description: string | null;
  createdAt: Date;
}

export const auditSelect = {
  id: true,
  entityType: true,
  entityId: true,
  action: true,
  actor: true,
  actorType: true,
  beforeValue: true,
  afterValue: true,
  description: true,
  createdAt: true,
} as const;

function viaOf(row: AuditRow): "thesis" | "app" | "mcp" {
  const after = row.afterValue as { via?: unknown } | null;
  if (after && typeof after === "object" && after.via === "thesis")
    return "thesis";
  return row.actorType === "API" ? "mcp" : "app";
}

function subjectUserId(row: AuditRow): string | null {
  if (row.entityType === "User") return row.entityId;
  const after = row.afterValue as { userId?: unknown } | null;
  return after && typeof after.userId === "string" ? after.userId : null;
}

export async function serializeActivity(
  rows: readonly AuditRow[],
  pii: boolean,
) {
  const people = await peopleById(
    rows.flatMap((row) => [row.actor, subjectUserId(row) ?? row.actor]),
    pii,
  );
  const personFor = (id: string): Person => people.get(id) ?? unknownPerson(id);
  return rows.map((row) => {
    const subject = subjectUserId(row);
    const details: Record<string, unknown> = {};
    if (pii && row.description)
      details.description = scrubText(row.description);
    if (row.beforeValue != null) details.before = scrubValue(row.beforeValue);
    if (row.afterValue != null) details.after = scrubValue(row.afterValue);
    return {
      id: row.id,
      actor: personFor(row.actor),
      via: viaOf(row),
      action: row.action,
      target: `${row.entityType}:${row.entityId}`,
      user: subject && people.has(subject) ? personFor(subject) : null,
      details,
      at: row.createdAt.toISOString(),
    };
  });
}
