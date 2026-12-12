import { prisma } from "@/lib/prisma";
import { defineModule, defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { ok } from "../../types";
import { fields, optional } from "../../validation";
import { auditSelect, serializeActivity } from "./serialize";

function targetFilter(target: string | undefined) {
  if (!target) return {};
  const [entityType, ...rest] = target.split(":");
  const entityId = rest.join(":");
  return { entityType, ...(entityId ? { entityId } : {}) };
}

export const activityModule = defineModule({
  key: "activity",
  actions: ["list"],
  superadminActions: ["list"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/activity",
      action: "list",
      minRole: "superadmin",
      query: {
        ...pageFields,
        target: optional(fields.string({ max: 200 })),
        actor: optional(fields.string({ max: 200 })),
        action: optional(fields.string({ max: 100 })),
      },
      handler: async ({ claims, query }) => {
        const window = pageWindow(query);
        const where = {
          ...targetFilter(query.target),
          ...(query.actor ? { actor: query.actor } : {}),
          ...(query.action ? { action: query.action } : {}),
        };
        const [rows, total] = await Promise.all([
          prisma.auditLog.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip: window.offset,
            take: window.limit + 1,
            select: auditSelect,
          }),
          prisma.auditLog.count({ where }),
        ]);
        const page = buildPage(rows, window, total);
        return ok({
          ...page,
          data: await serializeActivity(page.data, claims.pii),
        });
      },
    }),
  ],
});
