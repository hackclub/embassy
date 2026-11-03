"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { createLogger } from "@/lib/logger";
import { notifyOrdersFulfilled } from "@/lib/services/order-notify.service";
import {
  fulfillOrders,
  parseBulkOrderIds,
  refundOrders,
  reopenOrder,
  reopenOrders,
  FulfillmentError,
} from "@/lib/services/fulfillment.service";

export type FulfillmentFormState = { error?: string; ok?: string } | undefined;

const fulfillmentLog = createLogger({ component: "actions-fulfillment" });

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop/fulfillment");
  return hasRole(actor.role, "ADMIN") ? actor : null;
}

async function requireSuperadmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop/fulfillment");
  return hasRole(actor.role, "SUPERADMIN") ? actor : null;
}

const fulfillmentNoteSchema = z
  .string()
  .trim()
  .max(500, "Note is too long (500 characters max)")
  .optional();

function revalidateFulfillment() {
  revalidatePath("/admin/shop/fulfillment");
  revalidatePath("/admin/shop");
  revalidatePath("/me/shop");
}

function parseNote(formData: FormData): z.infer<typeof fulfillmentNoteSchema> {
  const raw = formData.get("fulfillmentNote");
  if (typeof raw !== "string" || raw.trim().length === 0) return undefined;
  return raw.trim();
}

export type FulfillmentResult = FulfillmentFormState & {
  affectedIds?: string[];
};

export async function fulfillShopOrdersAction(
  _prev: FulfillmentFormState,
  formData: FormData,
): Promise<FulfillmentResult> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const orderIds = parseBulkOrderIds(formData.getAll("orderId"));
  if (orderIds.length === 0) return { error: "Select at least one order." };

  const parsed = fulfillmentNoteSchema.safeParse(parseNote(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid note." };
  }
  const note = parsed.data ?? null;

  let result;
  try {
    result = await fulfillOrders(orderIds, { actorId: actor.id, note });
  } catch {
    return { error: "Couldn't mark those orders delivered. Try again." };
  }

  for (const id of result.fulfilled) {
    await auditLog({
      entityType: "ShopOrder",
      entityId: id,
      action: "SHOP_ORDER_FULFILLED",
      actor: actor.id,
      actorType: "ADMIN",
      beforeValue: { status: "PENDING" },
      afterValue: { status: "FULFILLED", note },
      description: note
        ? `Marked shop order as delivered: ${note}`
        : "Marked shop order as delivered",
    });
  }

  try {
    await notifyOrdersFulfilled(result.fulfilled);
  } catch (error) {
    fulfillmentLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "fulfilled-order DMs could not be queued",
    );
  }

  revalidateFulfillment();

  if (result.fulfilled.length === 0) {
    return { error: "None of those orders were still pending." };
  }
  return {
    affectedIds: result.fulfilled,
    ok:
      result.skipped.length === 0
        ? `Delivered ${result.fulfilled.length} order${
            result.fulfilled.length === 1 ? "" : "s"
          }.`
        : `Delivered ${result.fulfilled.length}; ${result.skipped.length} had already been handled.`,
  };
}

export async function reopenShopOrdersAction(
  _prev: FulfillmentFormState,
  formData: FormData,
): Promise<FulfillmentResult> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const orderIds = parseBulkOrderIds(formData.getAll("orderId"));
  if (orderIds.length === 0) return { error: "Missing order." };

  const result = await reopenOrders(orderIds);
  if (result.reopened.length === 0) {
    return { error: "Only delivered orders can be put back in the queue." };
  }

  for (const id of result.reopened) {
    await auditLog({
      entityType: "ShopOrder",
      entityId: id,
      action: "SHOP_ORDER_REOPENED",
      actor: actor.id,
      actorType: "ADMIN",
      beforeValue: { status: "FULFILLED" },
      afterValue: { status: "PENDING" },
      description: "Put a delivered shop order back in the queue",
    });
  }

  revalidateFulfillment();
  return {
    affectedIds: result.reopened,
    ok: `Put ${result.reopened.length} order${
      result.reopened.length === 1 ? "" : "s"
    } back in the queue.`,
  };
}

export async function reopenShopOrderAction(
  _prev: FulfillmentFormState,
  formData: FormData,
): Promise<FulfillmentResult> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const [orderId] = parseBulkOrderIds([formData.get("orderId")]);
  if (!orderId) return { error: "Missing order." };

  try {
    await reopenOrder(orderId);
  } catch (err) {
    if (err instanceof FulfillmentError) return { error: err.message };
    return { error: "Couldn't put that order back. Try again." };
  }

  await auditLog({
    entityType: "ShopOrder",
    entityId: orderId,
    action: "SHOP_ORDER_REOPENED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: "FULFILLED" },
    afterValue: { status: "PENDING" },
    description: "Put a delivered shop order back in the queue",
  });

  revalidateFulfillment();
  return { affectedIds: [orderId], ok: "Order is back in the queue." };
}

export async function refundShopOrdersAction(
  _prev: FulfillmentFormState,
  formData: FormData,
): Promise<FulfillmentResult> {
  const actor = await requireSuperadmin();
  if (!actor) {
    return { error: "Only superadmins can cancel and refund orders." };
  }

  const orderIds = parseBulkOrderIds(formData.getAll("orderId"));
  if (orderIds.length === 0) return { error: "Select at least one order." };

  const result = await refundOrders(orderIds, { actorId: actor.id });

  for (const id of result.refunded) {
    const credits = result.creditsRefunded[id] ?? 0;
    await auditLog({
      entityType: "ShopOrder",
      entityId: id,
      action: "SHOP_ORDER_CANCELLED",
      actor: actor.id,
      actorType: "ADMIN",
      afterValue: { status: "CANCELLED", creditsRefunded: credits },
      description: `Cancelled shop order and refunded ${credits} credits`,
    });
  }

  revalidateFulfillment();

  if (result.refunded.length === 0) {
    const first = result.failed[0];
    return {
      error: first
        ? `Couldn't refund those orders: ${first.reason}`
        : "Couldn't refund those orders.",
    };
  }
  return {
    affectedIds: result.refunded,
    ok:
      result.failed.length === 0
        ? `Refunded ${result.refunded.length} order${
            result.refunded.length === 1 ? "" : "s"
          }.`
        : `Refunded ${result.refunded.length}; ${result.failed.length} failed and were left untouched.`,
  };
}
