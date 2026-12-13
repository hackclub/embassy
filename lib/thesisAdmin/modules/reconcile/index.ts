import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { defineModule, defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { ok } from "../../types";
import {
  decidedLimit,
  decidedStatuses,
  decidedWindowMs,
  openStatuses,
  reconcileSelect,
  serializeReconcileRow,
} from "./serialize";

const sentToReview: Prisma.SubmissionWhereInput = {
  reviewPlatform: "thesis",
  teamLeadSubmissionId: null,
};

export const reconcileModule = defineModule({
  key: "reconcile",
  actions: ["list"],
  statuses: ["submitted", "fraud_review", "accepted", "rejected"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/submissions/reconcile",
      action: "list",
      query: pageFields,
      handler: async ({ query }) => {
        const window = pageWindow(query);
        const recentlyDecided = await prisma.submission.findMany({
          where: {
            ...sentToReview,
            status: { in: [...decidedStatuses] },
            updatedAt: { gte: new Date(Date.now() - decidedWindowMs) },
          },
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
          take: decidedLimit,
          select: { id: true },
        });
        const where: Prisma.SubmissionWhereInput = {
          ...sentToReview,
          OR: [
            { status: { in: [...openStatuses] } },
            { id: { in: recentlyDecided.map((row) => row.id) } },
          ],
        };
        const [rows, total] = await Promise.all([
          prisma.submission.findMany({
            where,
            orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
            skip: window.offset,
            take: window.limit + 1,
            select: reconcileSelect,
          }),
          prisma.submission.count({ where }),
        ]);
        const page = buildPage(rows, window, total);
        return ok({
          data: page.data.map(serializeReconcileRow),
          next_cursor: page.next_cursor,
          total: page.total,
        });
      },
    }),
  ],
});
