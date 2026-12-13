import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";
import { notFound } from "../../errors";
import { defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { personSelect, serializePeople, serializePerson } from "../../person";
import { ok } from "../../types";
import { fields, optional } from "../../validation";
import {
  findShopOrder,
  orderSelect,
  queueWhere,
  serializeOrders,
  shopOrderWhere,
} from "./serialize";
import { buildWindow, windowStart } from "./window";

const maxFulfillers = 20;

async function loadWindow(now: Date, weeks: number, targetDays: number) {
  const start = windowStart(now, weeks);
  const [open, placed, fulfilled, byStaff] = await Promise.all([
    prisma.shopOrder.findMany({
      where: { status: "PENDING", ...shopOrderWhere },
      select: { createdAt: true, quantity: true, creditsSpent: true },
    }),
    prisma.shopOrder.findMany({
      where: { createdAt: { gte: start }, ...shopOrderWhere },
      select: { createdAt: true },
    }),
    prisma.shopOrder.findMany({
      where: {
        status: "FULFILLED",
        fulfilledAt: { gte: start },
        ...shopOrderWhere,
      },
      select: { createdAt: true, fulfilledAt: true },
    }),
    prisma.shopOrder.groupBy({
      by: ["fulfilledById"],
      where: {
        ...shopOrderWhere,
        status: "FULFILLED",
        fulfilledAt: { gte: start },
        fulfilledById: { not: null },
      },
      _count: { _all: true },
    }),
  ]);
  const counts = byStaff
    .flatMap((row) =>
      row.fulfilledById
        ? [{ id: row.fulfilledById, fulfilled: row._count._all }]
        : [],
    )
    .sort((left, right) => right.fulfilled - left.fulfilled)
    .slice(0, maxFulfillers);
  const staffRows = await prisma.user.findMany({
    where: { id: { in: counts.map((row) => row.id) } },
    select: personSelect(false),
  });
  const people = await serializePeople(staffRows, { pii: false });
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const window = buildWindow({
    now,
    weeks,
    targetDays,
    openCreatedAt: open.map((row) => row.createdAt),
    placedAt: placed.map((row) => row.createdAt),
    fulfilled: fulfilled.flatMap((row) =>
      row.fulfilledAt
        ? [{ createdAt: row.createdAt, fulfilledAt: row.fulfilledAt }]
        : [],
    ),
  });
  return {
    ...window,
    open: {
      ...window.open,
      units: open.reduce((sum, row) => sum + row.quantity, 0),
      cost: stampAmount(open.reduce((sum, row) => sum + row.creditsSpent, 0)),
    },
    fulfillers: counts.flatMap((row) => {
      const user = peopleById.get(row.id);
      return user ? [{ user, fulfilled: row.fulfilled }] : [];
    }),
  };
}

const statusValues = {
  pending: "PENDING",
  fulfilled: "FULFILLED",
  cancelled: "CANCELLED",
} as const;

export async function loadOrderSummary(id: string, pii: boolean) {
  const row = await findShopOrder(id, orderSelect(pii));
  if (!row) throw notFound("That order no longer exists.");
  const [order] = await serializeOrders([row], pii);
  return order;
}

export const readRoutes = [
  defineRoute({
    method: "GET",
    pattern: "/orders/window",
    action: "window",
    query: {
      weeks: optional(fields.integer({ min: 4, max: 52 })),
      targetDays: optional(fields.integer({ min: 1, max: 365 })),
    },
    handler: async ({ query }) =>
      ok(
        await loadWindow(new Date(), query.weeks ?? 12, query.targetDays ?? 14),
      ),
  }),
  defineRoute({
    method: "GET",
    pattern: "/orders",
    action: "list",
    query: {
      ...pageFields,
      status: optional(
        fields.oneOf(["pending", "fulfilled", "cancelled"] as const),
      ),
      queue: optional(fields.oneOf(["manual", "grants"] as const)),
      q: optional(fields.string({ max: 100 })),
      item: optional(fields.string({ max: 64 })),
      category: optional(fields.string({ max: 100 })),
      region: optional(fields.string({ max: 32 })),
      minAgeDays: optional(fields.integer({ min: 0, max: 3650 })),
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
          shopOrderWhere,
          query.status ? { status: statusValues[query.status] } : {},
          query.queue ? queueWhere(query.queue) : {},
          query.item ? { itemId: query.item } : {},
          query.category ? { item: { category: query.category } } : {},
          query.region ? { region: query.region } : {},
          query.minAgeDays !== undefined
            ? {
                createdAt: {
                  lte: new Date(Date.now() - query.minAgeDays * 86_400_000),
                },
              }
            : {},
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
      const row = await findShopOrder(id, {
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
      });
      if (!row) throw notFound("That order no longer exists.");
      const [order] = await serializeOrders([row], claims.pii);
      const person = await serializePerson(row.user, { pii: claims.pii });
      const others = await prisma.shopOrder.findMany({
        where: { userId: row.user.id, id: { not: id }, ...shopOrderWhere },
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
