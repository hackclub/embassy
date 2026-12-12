import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";
import { notFound } from "../../errors";
import { defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { personSelect, serializePerson } from "../../person";
import { ok } from "../../types";
import { fields, optional } from "../../validation";
import { orderSelect, queueWhere, serializeOrders } from "./serialize";

const statusValues = {
  pending: "PENDING",
  fulfilled: "FULFILLED",
  cancelled: "CANCELLED",
} as const;

export async function loadOrderSummary(id: string, pii: boolean) {
  const row = await prisma.shopOrder.findUnique({
    where: { id },
    select: orderSelect(pii),
  });
  if (!row) throw notFound("That order no longer exists.");
  const [order] = await serializeOrders([row], pii);
  return order;
}

export const readRoutes = [
  defineRoute({
    method: "GET",
    pattern: "/orders",
    action: "list",
    query: {
      ...pageFields,
      status: optional(
        fields.oneOf(["pending", "fulfilled", "cancelled"] as const),
      ),
      queue: optional(fields.oneOf(["manual", "grants", "passports"] as const)),
      q: optional(fields.string({ max: 100 })),
    },
    handler: async ({ query, claims }) => {
      const window = pageWindow(query);
      const search: Prisma.ShopOrderWhereInput[] = query.q
        ? [
            { id: query.q },
            { item: { name: { contains: query.q, mode: "insensitive" } } },
            { user: { slackId: query.q } },
            ...(claims.pii
              ? [
                  {
                    user: {
                      email: {
                        contains: query.q,
                        mode: "insensitive" as const,
                      },
                    },
                  },
                  {
                    user: {
                      name: { contains: query.q, mode: "insensitive" as const },
                    },
                  },
                ]
              : []),
          ]
        : [];
      const where: Prisma.ShopOrderWhereInput = {
        AND: [
          query.status ? { status: statusValues[query.status] } : {},
          query.queue ? queueWhere(query.queue) : {},
          search.length > 0 ? { OR: search } : {},
        ],
      };
      const [rows, total] = await Promise.all([
        prisma.shopOrder.findMany({
          where,
          select: orderSelect(claims.pii),
          orderBy: [
            { createdAt: query.status === "pending" ? "asc" : "desc" },
            { id: "asc" },
          ],
          skip: window.offset,
          take: window.limit + 1,
        }),
        prisma.shopOrder.count({ where }),
      ]);
      const data = await serializeOrders(rows, claims.pii);
      return ok(buildPage(data, window, total));
    },
  }),
  defineRoute({
    method: "GET",
    pattern: "/orders/:id",
    action: "get",
    handler: async ({ params, claims }) => {
      const id = params.id as string;
      const row = await prisma.shopOrder.findUnique({
        where: { id },
        select: {
          ...orderSelect(claims.pii),
          cancelledAt: true,
          fulfilledAt: true,
          user: {
            select: {
              ...personSelect(claims.pii),
              creditsBalance: true,
              id: true,
            },
          },
        },
      });
      if (!row) throw notFound("That order no longer exists.");
      const [order] = await serializeOrders([row], claims.pii);
      const person = await serializePerson(row.user, { pii: claims.pii });
      const others = await prisma.shopOrder.findMany({
        where: { userId: row.user.id, id: { not: id } },
        select: orderSelect(false),
        orderBy: { createdAt: "desc" },
        take: 10,
      });
      const activity = await prisma.auditLog.findMany({
        where: { entityType: "ShopOrder", entityId: id },
        select: { id: true, action: true, actorType: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      const country = person.pii?.address?.country ?? null;
      return ok({
        order: {
          ...order,
          ship_country: country,
          country_mismatch: null,
          history: [
            { kind: "created", at: row.createdAt.toISOString() },
            ...(row.fulfilledAt
              ? [{ kind: "fulfilled", at: row.fulfilledAt.toISOString() }]
              : []),
            ...(row.cancelledAt
              ? [{ kind: "cancelled", at: row.cancelledAt.toISOString() }]
              : []),
          ],
        },
        user: { ...person, balance: stampAmount(row.user.creditsBalance) },
        other_orders: await serializeOrders(others, false),
        activity: activity.map((entry) => ({
          id: entry.id,
          action: entry.action,
          actor_type: entry.actorType,
          at: entry.createdAt.toISOString(),
        })),
      });
    },
  }),
];
