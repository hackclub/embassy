import { prisma } from "@/lib/prisma";
import { defineModule, defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { ok } from "../../types";
import { decidedWhere, historySelect, serializeHistory } from "./serialize";

export const reviewHistoryModule = defineModule({
  key: "review_history",
  actions: ["list"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/review-history",
      action: "list",
      systemOk: false,
      query: pageFields,
      handler: async ({ query }) => {
        const window = pageWindow(query);
        const rows = await prisma.submission.findMany({
          where: decidedWhere,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          skip: window.offset,
          take: window.limit + 1,
          select: historySelect,
        });
        const page = buildPage(rows, window);
        return ok({
          records: page.data.flatMap((row) => serializeHistory(row) ?? []),
          next_cursor: page.next_cursor,
        });
      },
    }),
  ],
});
