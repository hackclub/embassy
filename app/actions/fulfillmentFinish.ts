"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { notifyOrdersFulfilled } from "@/lib/services/order-notify.service";
import { FulfillmentError } from "@/lib/services/fulfillment.service";
import {
  markOrderShipped,
  sendOrderAsGrant,
} from "@/lib/services/fulfillment-finish.service";
import {
  overInternalCost,
  parseGrantInput,
  parseShippedInput,
} from "@/lib/shop-fulfillment-input";

export type FinishFormState =
  { error?: string; ok?: string; warning?: string } | undefined;

const finishLog = createLogger({ component: "actions-fulfillment-finish" });

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop/fulfillment");
  return hasRole(actor.role, "ADMIN") ? actor : null;
}

function field(formData: FormData, name: string): string {
  const raw = formData.get(name);
  return typeof raw === "string" ? raw : "";
}

function revalidateFulfillment() {
  revalidatePath("/admin/shop/fulfillment");
  revalidatePath("/admin/grants");
  revalidatePath("/me/orders");
}

function failureMessage(error: unknown, fallback: string): string {
  return error instanceof FulfillmentError ? error.message : fallback;
}

export async function markShippedAction(
  _prev: FinishFormState,
  formData: FormData,
): Promise<FinishFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const orderId = field(formData, "orderId");
  if (!orderId) return { error: "Missing order." };
  const parsed = parseShippedInput({
    actualCostDollars: field(formData, "actualCostDollars"),
    note: field(formData, "fulfillmentNote"),
  });
  if (!parsed.ok) return { error: parsed.error };

  const order = await prisma.shopOrder.findUnique({
    where: { id: orderId },
    select: { quantity: true, item: { select: { costCents: true } } },
  });
  if (!order) return { error: "Order not found." };

  try {
    await markOrderShipped(orderId, { actorId: actor.id, ...parsed.value });
  } catch (error) {
    return {
      error: failureMessage(
        error,
        "Couldn't mark that order shipped. Try again.",
      ),
    };
  }

  await auditLog({
    entityType: "ShopOrder",
    entityId: orderId,
    action: "SHOP_ORDER_SHIPPED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: "PENDING" },
    afterValue: {
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      actualCostCents: parsed.value.actualCostCents,
      note: parsed.value.note,
    },
    description: "Marked shop order as shipped with its actual cost",
  });

  try {
    await notifyOrdersFulfilled([orderId]);
  } catch (error) {
    finishLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "shipped-order DM could not be queued",
    );
  }

  revalidateFulfillment();
  const over = overInternalCost(
    parsed.value.actualCostCents,
    order.item.costCents,
    order.quantity,
  );
  return {
    ok: "Marked shipped.",
    ...(over
      ? { warning: "That cost is above the item's internal cost." }
      : {}),
  };
}

export async function sendAsGrantAction(
  _prev: FinishFormState,
  formData: FormData,
): Promise<FinishFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const orderId = field(formData, "orderId");
  if (!orderId) return { error: "Missing order." };
  const parsed = parseGrantInput({
    grantDollars: field(formData, "grantDollars"),
    reason: field(formData, "grantReason"),
  });
  if (!parsed.ok) return { error: parsed.error };

  try {
    await sendOrderAsGrant(orderId, parsed.value);
  } catch (error) {
    return {
      error: failureMessage(error, "Couldn't queue that grant. Try again."),
    };
  }

  await auditLog({
    entityType: "ShopOrder",
    entityId: orderId,
    action: "SHOP_ORDER_GRANT_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: "PENDING" },
    afterValue: {
      status: "PENDING",
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: parsed.value.grantCents,
      reason: parsed.value.reason,
    },
    description: "Queued shop order to be sent as an HCB grant",
  });

  revalidateFulfillment();
  return { ok: "Queued for the grant export." };
}
