import { defineModule, defineRoute } from "../../module";
import { stampField } from "../../currency";
import { notFound } from "../../errors";
import { pageFields } from "../../pagination";
import { ok } from "../../types";
import { fields, nullable, optional } from "../../validation";
import { userDetail } from "./detail";
import { ledgerPage } from "./ledger";
import { listUsers } from "./list";
import { adjustBalanceHandler, banHandler, unbanHandler } from "./mutations";
import { prisma } from "@/lib/prisma";

const reason = () => fields.string({ min: 3, max: 500 });

export const usersModule = defineModule({
  key: "users",
  actions: ["list", "get", "ban", "unban", "adjust_balance", "ledger"],
  superadminActions: ["ban", "unban"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/users",
      action: "list",
      query: {
        ...pageFields,
        q: optional(fields.string({ max: 100 })),
        status: optional(fields.oneOf(["active", "banned"] as const)),
        sort: optional(
          fields.oneOf(["joined", "balance", "approved_hours"] as const),
        ),
      },
      handler: async ({ claims, query }) =>
        ok(await listUsers(query, claims.pii)),
    }),
    defineRoute({
      method: "GET",
      pattern: "/users/:id",
      action: "get",
      handler: async ({ claims, params }) =>
        ok(
          await userDetail(
            params.id as string,
            claims.pii,
            claims.role === "superadmin",
          ),
        ),
    }),
    defineRoute({
      method: "POST",
      pattern: "/users/:id/ban",
      action: "ban",
      body: {
        reason: reason(),
        expiresAt: optional(nullable(fields.timestamp())),
      },
      handler: banHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/users/:id/unban",
      action: "unban",
      handler: unbanHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/users/:id/balance",
      action: "adjust_balance",
      mutatesMoney: true,
      body: {
        amount: stampField(),
        reason: reason(),
        kind: fields.oneOf(["manual", "correction"] as const),
      },
      handler: adjustBalanceHandler,
    }),
    defineRoute({
      method: "GET",
      pattern: "/users/:id/ledger",
      action: "ledger",
      query: pageFields,
      handler: async ({ claims, params, query }) => {
        const exists = await prisma.user.findUnique({
          where: { id: params.id as string },
          select: { id: true },
        });
        if (!exists) throw notFound("No such user.");
        return ok(await ledgerPage(params.id as string, query, claims.pii));
      },
    }),
  ],
});
