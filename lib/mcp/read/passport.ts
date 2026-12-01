import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { actorNameResolver, actorNameSelect } from "./actorNames";
import { prisma } from "@/lib/prisma";
import { orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { OrderStatus, OrderTransition } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { iso, page, pageArgs, toolResult, type McpActor } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

const headerFields = {
  id: true,
  org: { select: { name: true } },
  ysws: { select: { name: true } },
  currentState: true,
  status: true,
  totalQuantity: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
  createdByUserId: true,
  recipientUserId: true,
  shopOrderId: true,
} satisfies Prisma.PassportOrderSelect;

type PassportHeader = Prisma.PassportOrderGetPayload<{ select: typeof headerFields }> & {
  user: { slackId: string | null; displayName?: string | null } | null;
};

function headerSelectFor(actor: McpActor) {
  return { ...headerFields, user: { select: actorNameSelect(actor) } };
}

function passportHeader(order: PassportHeader, createdByName: string | null) {
  return {
    id: order.id,
    orgName: order.org.name,
    yswsName: order.ysws.name,
    currentState: order.currentState,
    status: order.status,
    totalQuantity: order.totalQuantity,
    createdAt: iso(order.createdAt),
    updatedAt: iso(order.updatedAt),
    archivedAt: iso(order.archivedAt),
    createdByUserId: order.createdByUserId,
    createdByName,
    recipientUserId: order.recipientUserId,
    shopOrderId: order.shopOrderId,
  };
}

export function registerPassportReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_passport_orders",
    {
      description: "List passport orders with state, quantity and the users involved.",
      inputSchema: z.object({
        orgId: z.string().min(1).optional(),
        yswsId: z.string().min(1).optional(),
        status: z.enum(OrderStatus).optional(),
        currentState: z.enum(OrderTransition).optional(),
        archived: z.boolean().optional(),
        ...pageFields,
      }),
    },
    async ({ orgId, yswsId, status, currentState, archived, limit, offset }) => {
      const scope = await orgScopeForActor({ id: actor.userId, role: actor.role });
      const where: Prisma.PassportOrderWhereInput = {
        ...orgScopeWhere(scope, "orgId"),
      };
      if (orgId) where.orgId = orgId;
      if (yswsId) where.yswsId = yswsId;
      if (status) where.status = status;
      if (currentState) where.currentState = currentState;
      if (archived !== undefined) where.archivedAt = archived ? { not: null } : null;

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.passportOrder.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: headerSelectFor(actor),
        }),
        prisma.passportOrder.count({ where }),
      ]);

      const nameOf = await actorNameResolver(
        actor,
        rows.map((row) => row.user),
      );
      const items = rows.map((row) => passportHeader(row, nameOf(row.user)));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "get_passport_order",
    {
      description: "Fetch one passport order with event history and shipments.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const scope = await orgScopeForActor({ id: actor.userId, role: actor.role });
      const order = await prisma.passportOrder.findFirst({
        where: { id, ...orgScopeWhere(scope, "orgId") },
        select: {
          ...headerSelectFor(actor),
          _count: { select: { recipients: true } },
          events: {
            orderBy: { createdAt: "desc" },
            select: {
              eventType: true,
              status: true,
              previousState: true,
              newState: true,
              actorType: true,
              createdAt: true,
            },
          },
          shipments: {
            orderBy: { createdAt: "desc" },
            select: {
              trackingNumber: true,
              carrier: true,
              status: true,
              shippedAt: true,
              deliveredAt: true,
              createdAt: true,
            },
          },
        },
      });
      if (!order) throw new Error("Passport order not found.");

      return toolResult({
        ...passportHeader(order, (await actorNameResolver(actor, [order.user]))(order.user)),
        recipientCount: order._count.recipients,
        events: order.events.map((event) => ({
          ...event,
          createdAt: iso(event.createdAt),
        })),
        shipments: order.shipments.map((shipment) => ({
          ...shipment,
          shippedAt: iso(shipment.shippedAt),
          deliveredAt: iso(shipment.deliveredAt),
          createdAt: iso(shipment.createdAt),
        })),
      });
    },
  );
}
