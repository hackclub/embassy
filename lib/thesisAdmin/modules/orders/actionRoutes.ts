import logger from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { GrantExportError } from "@/lib/services/grant-export.service";
import {
  exportGrantsWithAudit,
  fulfillWithAudit,
  queueGrantWithAudit,
  refundWithAudit,
  reopenOneWithAudit,
  shipWithAudit,
  unqueueGrantWithAudit,
} from "@/lib/services/fulfillment-admin.service";
import { maxCostCents } from "@/lib/shop-cost";
import { grantLimitCents, parseGrantInput } from "@/lib/shop-fulfillment-input";
import { parseStampAmount } from "../../currency";
import { conflict, forbidden, invalid, notFound } from "../../errors";
import { defineRoute } from "../../module";
import { personSelect, serializePerson } from "../../person";
import { staffActor } from "../../staffActor";
import { viaServices } from "../../serviceErrors";
import { ok } from "../../types";
import { fields, nullable, optional, type Field } from "../../validation";
import { loadOrderSummary } from "./readRoutes";
import { findShopOrder, shopOrderWhere } from "./serialize";

const maxBulk = 100;

function idListField(): Field<string[]> {
  return {
    optional: false,
    parse: (value) => {
      if (
        !Array.isArray(value) ||
        value.length === 0 ||
        value.length > maxBulk
      ) {
        throw invalid(`ids must hold 1 to ${maxBulk} order ids.`, "ids");
      }
      const parsed = value.map((entry) =>
        fields.string({ max: 64 }).parse(entry, "ids"),
      );
      return [...new Set(parsed)];
    },
  };
}

function proofUrlField(): Field<string> {
  return {
    optional: false,
    parse: (value, name) => {
      const url = fields.string({ max: 500 }).parse(value, name);
      if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(url))
        throw invalid(`${name} must be an https:// link.`, name);
      return url;
    },
  };
}

function currencyAmountField(): Field<number> {
  return {
    optional: false,
    parse: (value) => {
      const row = value as { amount?: unknown; unit?: unknown } | null;
      if (!row || typeof row !== "object" || row.unit !== "stamps") {
        throw invalid("amount must be {amount, unit: stamps}.", "amount");
      }
      return parseStampAmount(row.amount, "amount");
    },
  };
}

async function requirePending(id: string) {
  const order = await findShopOrder(id, { creditsSpent: true });
  if (!order) throw notFound("That order no longer exists.");
  return order;
}

async function shopOrderIds(
  ids: readonly string[] | undefined,
  status?: "PENDING",
) {
  const rows = await prisma.shopOrder.findMany({
    where: {
      ...shopOrderWhere,
      ...(ids ? { id: { in: [...ids] } } : {}),
      ...(status ? { status } : {}),
    },
    select: { id: true },
  });
  const found = new Set(rows.map((row) => row.id));
  return ids ? ids.filter((id) => found.has(id)) : [...found];
}

async function audit(
  context: Parameters<typeof staffActor>[0],
  id: string,
  action: string,
  after = {},
) {
  await context.audit({ entityType: "ShopOrder", entityId: id, action, after });
}

export const actionRoutes = [
  defineRoute<
    object,
    {
      note: string | undefined;
      fulfilmentNote: string | undefined;
      proofUrl: string | undefined;
    }
  >({
    method: "POST",
    pattern: "/orders/:id/fulfil",
    action: "fulfil",
    body: {
      note: optional(fields.string({ max: 500 })),
      fulfilmentNote: optional(fields.string({ max: 500 })),
      proofUrl: optional(proofUrlField()),
    },
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      const actor = await staffActor(context);
      const note = context.body.fulfilmentNote ?? context.body.note ?? null;
      const result = await viaServices(() =>
        fulfillWithAudit(actor, [id], note),
      );
      if (result.fulfilled.length === 0)
        throw conflict("That order is not pending.");
      if (context.body.proofUrl) {
        await prisma.shopOrder.update({
          where: { id },
          data: { proofUrl: context.body.proofUrl },
        });
      }
      await audit(context, id, "THESIS_ORDER_FULFILLED");
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute<object, { proofUrl: string | null }>({
    method: "PUT",
    pattern: "/orders/:id/proof",
    action: "proof",
    body: { proofUrl: nullable(proofUrlField()) },
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      await prisma.shopOrder.update({
        where: { id },
        data: { proofUrl: context.body.proofUrl },
      });
      await audit(context, id, "THESIS_ORDER_PROOF_SET", {
        proof: context.body.proofUrl ? "set" : "cleared",
      });
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute<object, { ids: string[]; note: string | undefined }>({
    method: "POST",
    pattern: "/orders/fulfil",
    action: "fulfil_bulk",
    body: { ids: idListField(), note: optional(fields.string({ max: 500 })) },
    handler: async (context) => {
      const actor = await staffActor(context);
      const known = await shopOrderIds(context.body.ids);
      const unknown = context.body.ids.filter((id) => !known.includes(id));
      const result = await viaServices(() =>
        fulfillWithAudit(actor, known, context.body.note ?? null),
      );
      await audit(context, "bulk", "THESIS_ORDERS_FULFILLED", {
        count: result.fulfilled.length,
      });
      return ok({
        fulfilled: result.fulfilled,
        skipped: [
          ...result.skipped.map((id) => ({ id, reason: "Not pending." })),
          ...unknown.map((id) => ({ id, reason: "No such order." })),
        ],
      });
    },
  }),
  defineRoute<
    object,
    {
      actualCostCents: number;
      note: string | undefined;
      proofUrl: string | undefined;
    }
  >({
    method: "POST",
    pattern: "/orders/:id/ship",
    action: "ship",
    body: {
      actualCostCents: fields.integer({ min: 0, max: maxCostCents }),
      note: optional(fields.string({ max: 500 })),
      proofUrl: optional(proofUrlField()),
    },
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      const actor = await staffActor(context);
      const result = await viaServices(() =>
        shipWithAudit(actor, id, {
          actualCostCents: context.body.actualCostCents,
          note: context.body.note ?? null,
        }),
      );
      if (!result.found) throw notFound("That order no longer exists.");
      // the ship is committed, so everything after it is best effort and never throws
      try {
        if (context.body.proofUrl) {
          await prisma.shopOrder.update({
            where: { id },
            data: { proofUrl: context.body.proofUrl },
          });
        }
        await audit(context, id, "THESIS_ORDER_SHIPPED");
        return ok({
          order: await loadOrderSummary(id, context.claims.pii),
          over_internal_cost: result.overCost,
        });
      } catch (error) {
        logger.error(
          { err: error instanceof Error ? error.message : String(error), id },
          "thesis_admin_ship_answer_fallback",
        );
        return ok({
          order: { id, status: "fulfilled" },
          over_internal_cost: result.overCost,
        });
      }
    },
  }),
  defineRoute<object, { grantCents: number; reason: string }>({
    method: "POST",
    pattern: "/orders/:id/grant",
    action: "grant",
    mutatesMoney: true,
    body: {
      grantCents: fields.integer({ min: 1, max: maxCostCents }),
      reason: fields.string({ min: 3, max: 200 }),
    },
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      const order = await findShopOrder(id, {
        creditsSpent: true,
        quantity: true,
        item: { select: { costCents: true } },
      });
      if (!order) throw notFound("That order no longer exists.");
      const parsed = parseGrantInput({
        grantDollars: (context.body.grantCents / 100).toFixed(2),
        reason: context.body.reason,
        maxGrantCents: grantLimitCents(
          order.creditsSpent,
          order.item?.costCents ?? null,
          order.quantity,
        ),
      });
      if (!parsed.ok) throw invalid(parsed.error, "grant_cents");
      const actor = await staffActor(context);
      await viaServices(() => queueGrantWithAudit(actor, id, parsed.value));
      await audit(context, id, "THESIS_ORDER_GRANT_QUEUED");
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute({
    method: "DELETE",
    pattern: "/orders/:id/grant",
    action: "grant",
    mutatesMoney: true,
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      const actor = await staffActor(context);
      await viaServices(() => unqueueGrantWithAudit(actor, id));
      await audit(context, id, "THESIS_ORDER_GRANT_UNQUEUED");
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute({
    method: "POST",
    pattern: "/orders/:id/reopen",
    action: "reopen",
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      const actor = await staffActor(context);
      await viaServices(() => reopenOneWithAudit(actor, id));
      await audit(context, id, "THESIS_ORDER_REOPENED");
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute<object, { reason: string; amount: number | undefined }>({
    method: "POST",
    pattern: "/orders/:id/refund",
    action: "refund",
    mutatesMoney: true,
    minRole: "superadmin",
    body: {
      reason: fields.string({ min: 3, max: 500 }),
      amount: optional(currencyAmountField()),
    },
    handler: async (context) => {
      const id = context.params.id as string;
      const order = await requirePending(id);
      if (
        context.body.amount !== undefined &&
        context.body.amount !== order.creditsSpent
      ) {
        throw invalid("Only a full refund is supported.", "amount");
      }
      const actor = await staffActor(context);
      const result = await viaServices(() => refundWithAudit(actor, [id]));
      const failure = result.failed[0];
      if (failure) throw conflict(failure.reason);
      await audit(context, id, "THESIS_ORDER_REFUNDED", {
        reason: context.body.reason,
      });
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute({
    method: "GET",
    pattern: "/orders/:id/fulfilment",
    action: "fulfilment",
    minRole: "superadmin",
    handler: async (context) => {
      if (!context.claims.pii)
        throw forbidden("Personal data needs x-thesis-pii.");
      const id = context.params.id as string;
      const row = await findShopOrder(id, {
        fulfillmentNote: true,
        user: { select: personSelect(true) },
      });
      if (!row) throw notFound("That order no longer exists.");
      await audit(context, id, "THESIS_ORDER_FULFILMENT_READ");
      const person = await serializePerson(row.user, { pii: true });
      return ok({
        order_id: id,
        fulfilment_note: row.fulfillmentNote,
        recipient: person.pii,
      });
    },
  }),
  defineRoute<object, { fulfilmentNote: string | null }>({
    method: "PUT",
    pattern: "/orders/:id/fulfilment",
    action: "fulfilment",
    minRole: "superadmin",
    body: { fulfilmentNote: nullable(fields.string({ min: 0, max: 500 })) },
    handler: async (context) => {
      const id = context.params.id as string;
      await requirePending(id);
      await prisma.shopOrder.update({
        where: { id },
        data: { fulfillmentNote: context.body.fulfilmentNote || null },
      });
      await audit(context, id, "THESIS_ORDER_FULFILMENT_NOTE_SET");
      return ok({ order: await loadOrderSummary(id, context.claims.pii) });
    },
  }),
  defineRoute<object, { markFulfilled: boolean; ids: string[] | undefined }>({
    method: "POST",
    pattern: "/grants/export",
    action: "grants_export",
    mutatesMoney: true,
    minRole: "superadmin",
    body: { markFulfilled: fields.boolean(), ids: optional(idListField()) },
    handler: async (context) => {
      if (!context.claims.pii)
        throw forbidden("Personal data needs x-thesis-pii.");
      const actor = await staffActor(context);
      const ids = await shopOrderIds(context.body.ids, "PENDING");
      try {
        const { csv, orderIds } = await exportGrantsWithAudit(
          actor,
          context.body.markFulfilled,
          ids,
        );
        await audit(context, "grants", "THESIS_GRANTS_EXPORTED", {
          count: orderIds.length,
        });
        return ok({ csv, orders: orderIds });
      } catch (error) {
        if (error instanceof GrantExportError) {
          const issues = error.issues.map((issue) =>
            issue.replace(/invalid email ".*?"/, "invalid email"),
          );
          throw conflict(`${error.message} ${issues.join(" ")}`);
        }
        throw error;
      }
    },
  }),
];
