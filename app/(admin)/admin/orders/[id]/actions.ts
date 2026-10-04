"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasPIIAccess, hasRole, isOrgMember } from "@/lib/org";
import { isBypassUser } from "@/lib/bypass";
import { auditLog } from "@/lib/audit";
import { updateOrderState, InvalidOrderTransitionError } from "@/lib/services/order.service";
import { deliverOrderEmail } from "@/lib/services/email.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import logger from "@/lib/logger";
import type { OrderTransition, OrderStatus } from "@/generated/prisma/client";

export type OrderFormState = { error?: string; ok?: string } | undefined;

async function requireOrderAccess(actor: { id: string; role: string }, orgId: string) {
  if (actor.role !== "SUPERADMIN" && !isBypassUser(actor.id)) {
    if (!(await isOrgMember(actor.id, orgId))) {
      return { error: "You do not have access to this org." };
    }
  }
  return null;
}

const editOrderSchema = z.object({
  // Optional at the schema level: a caller without PII access is never sent the
  // stored legal name, so the edit form omits the field entirely and this
  // arrives undefined. The stored name is preserved rather than blanked, which
  // is why the length floor moved out of zod and into the branch below.
  recipientName: z
    .string()
    .trim()
    .min(2, "Enter the recipient's name")
    .max(80, "Name is too long")
    .optional(),
  recipientEmail: z.string().trim().email("Enter a valid recipient email"),
  note: z.string().trim().max(300, "Note is too long").optional(),
});

export async function updateOrderDetailsAction(
  _prev: OrderFormState,
  formData: FormData
): Promise<OrderFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Only admins can edit orders." };
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return { error: "Missing order." };

  const order = await prisma.passportOrder.findUnique({
    where: { id: orderId },
    select: { id: true, orgId: true, recipientEmail: true, recipientName: true, note: true },
  });
  if (!order) return { error: "Order not found." };
  const denied = await requireOrderAccess(actor, order.orgId);
  if (denied) return denied;

  const parsed = editOrderSchema.safeParse({
    recipientName: formData.get("recipientName"),
    recipientEmail: formData.get("recipientEmail"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const email = parsed.data.recipientEmail.toLowerCase();
  const emailChanged = email !== order.recipientEmail;

  // A superadmin supplies the name — it is what gets printed on the passport —
  // and must supply a usable one. Everyone else keeps whatever is already
  // stored, including null, so editing an email or a note never depends on a
  // field this caller is not allowed to see. A submitted name from a
  // non-superadmin is refused outright rather than quietly dropped, so a stale
  // or crafted form cannot write one.
  const canViewPII = hasPIIAccess(actor.role);
  const submittedName = parsed.data.recipientName;
  if (!canViewPII && submittedName) {
    return {
      error: "Only a superadmin can change the recipient's legal name.",
    };
  }
  const recipientName = canViewPII ? submittedName ?? null : order.recipientName;
  if (canViewPII && !recipientName) {
    return { error: "Enter the recipient's name" };
  }

  const linkedUser = emailChanged
    ? await prisma.user.findUnique({ where: { email }, select: { id: true } })
    : null;

  await prisma.passportOrder.update({
    where: { id: orderId },
    data: {
      recipientName: recipientName,
      recipientEmail: email,
      note: parsed.data.note ?? null,
      ...(emailChanged ? { recipientUserId: linkedUser?.id ?? null } : {}),
      ...(emailChanged
        ? {
            recipients: {
              updateMany: {
                where: { orderId, email: order.recipientEmail ?? "" },
                data: {
                  email,
                  name: recipientName,
                  userId: linkedUser?.id ?? null,
                },
              },
            },
          }
        : {
            recipients: {
              updateMany: {
                where: { orderId, email: email },
                data: { name: recipientName },
              },
            },
          }),
    },
  });

  await auditLog({
    entityType: "PassportOrder",
    entityId: orderId,
    action: "ORDER_UPDATED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: {
      recipientName: order.recipientName,
      recipientEmail: order.recipientEmail,
      note: order.note,
    },
    afterValue: {
      recipientName: recipientName,
      recipientEmail: email,
      note: parsed.data.note ?? null,
    },
    description: `Order details updated`,
  });

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { ok: "Order updated." };
}

const stateSchema = z.object({
  currentState: z.enum([
    "AWAITING_RECIPIENT_DETAILS",
    "RECIPIENT_DETAILS_RECEIVED",
    "DRAFTING",
    "DRAFT_READY",
    "SENT_TO_HQ",
    "RECEIVED_FROM_HQ",
    "SHIPPING",
    "DELIVERED",
    "CANCELLED",
    "ERROR",
  ] satisfies OrderTransition[]),
  status: z.enum(["PENDING", "CONFIRMED", "SHIPPED"] satisfies OrderStatus[]),
  reason: z.string().trim().max(300).optional(),
});

export async function updateOrderStateAction(
  _prev: OrderFormState,
  formData: FormData
): Promise<OrderFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Only admins can update order state." };
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return { error: "Missing order." };

  const order = await prisma.passportOrder.findUnique({
    where: { id: orderId },
    select: { id: true, orgId: true, currentState: true, status: true },
  });
  if (!order) return { error: "Order not found." };
  const denied = await requireOrderAccess(actor, order.orgId);
  if (denied) return denied;

  const parsed = stateSchema.safeParse({
    currentState: formData.get("currentState"),
    status: formData.get("status"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }
  if (parsed.data.currentState === order.currentState && parsed.data.status === order.status) {
    return { error: "Nothing to update — the order is already in this state." };
  }
  if (parsed.data.currentState === "CANCELLED" && !hasRole(actor.role, "SUPERADMIN")) {
    return { error: "Only superadmins can cancel an order." };
  }

  const previousState = order.currentState;

  try {
    await updateOrderState({
      orderId,
      newState: parsed.data.currentState,
      status: parsed.data.status,
      actor: actor.id,
      actorType: "ADMIN",
      description: parsed.data.reason
        ? `State changed from ${previousState} to ${parsed.data.currentState}: ${parsed.data.reason}`
        : `State changed from ${previousState} to ${parsed.data.currentState}`,
    });
  } catch (e) {
    if (e instanceof InvalidOrderTransitionError) {
      return { error: `Can't move an order from ${previousState.replaceAll("_", " ").toLowerCase()} to ${parsed.data.currentState.replaceAll("_", " ").toLowerCase()}.` };
    }
    return { error: "Couldn't update the order state. Try again." };
  }

  await auditLog({
    entityType: "PassportOrder",
    entityId: orderId,
    action: "ORDER_STATE_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { currentState: previousState, status: order.status },
    afterValue: { currentState: parsed.data.currentState, status: parsed.data.status },
    description: `Order state updated`,
  });

  if (parsed.data.currentState === "SHIPPING") {
    await deliverOrderEmail(orderId, "shipped");
  } else if (parsed.data.currentState === "DELIVERED") {
    await deliverOrderEmail(orderId, "delivered");
  }

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return {
    ok: `State updated to ${parsed.data.currentState.replaceAll("_", " ").toLowerCase()}.`,
  };
}

const createShipmentSchema = z.object({
  carrier: z.string().trim().min(2, "Enter a carrier").max(60, "Carrier is too long"),
  trackingNumber: z.string().trim().min(3, "Enter a tracking number").max(120, "Tracking number is too long"),
  note: z.string().trim().max(300).optional(),
});

export async function createShipmentAction(
  _prev: OrderFormState,
  formData: FormData
): Promise<OrderFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Only admins can add shipments." };
  }

  const orderId = String(formData.get("orderId") ?? "");
  if (!orderId) return { error: "Missing order." };

  const order = await prisma.passportOrder.findUnique({
    where: { id: orderId },
    select: { id: true, orgId: true, currentState: true, recipientEmail: true, recipientToken: true },
  });
  if (!order) return { error: "Order not found." };
  const denied = await requireOrderAccess(actor, order.orgId);
  if (denied) return denied;

  const parsed = createShipmentSchema.safeParse({
    carrier: formData.get("carrier"),
    trackingNumber: formData.get("trackingNumber"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid shipment details." };
  }

  const shipment = await prisma.shipment.create({
    data: {
      orderId,
      carrier: parsed.data.carrier,
      trackingNumber: parsed.data.trackingNumber,
      status: "label_created",
      recipientEmail: order.recipientEmail,
      note: parsed.data.note ?? null,
      shippedAt: new Date(),
    },
  });

  await prisma.orderEvent.create({
    data: {
      orderId,
      eventType: "SHIPMENT_CREATED",
      status: order.currentState === "SHIPPING" ? "SHIPPED" : "PENDING",
      previousState: order.currentState,
      newState: order.currentState,
      actor: actor.id,
      actorType: "ADMIN",
      description: `Shipment added (${parsed.data.carrier} ${parsed.data.trackingNumber})`,
    },
  });

  await auditLog({
    entityType: "PassportOrder",
    entityId: orderId,
    action: "SHIPMENT_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { shipmentId: shipment.id, carrier: parsed.data.carrier },
    description: `Shipment added to order`,
  });

  let advancedToShipping = false;
  let shippingError: string | null = null;
  if (order.currentState !== "SHIPPING" && order.currentState !== "DELIVERED") {
    try {
      await updateOrderState({
        orderId,
        newState: "SHIPPING",
        status: "SHIPPED",
        actor: actor.id,
        actorType: "ADMIN",
        description: `Shipped via ${parsed.data.carrier}`,
      });
      advancedToShipping = true;
    } catch (err) {
      // The shipment row is already written, so this is a partial success. It
      // used to be swallowed entirely, which left the order in its old state
      // while the recipient was emailed that it had shipped — the tracking page
      // and the internal pipeline then disagreed with no signal to anyone.
      shippingError = err instanceof Error ? err.message : "unknown error";
      logger.error(
        { err: shippingError, orderId },
        "shipment_added_but_state_transition_failed",
      );
    }
  }
  await deliverOrderEmail(orderId, "shipped");

  revalidatePath(`/admin/orders/${orderId}`);
  // This token is a bearer credential for the recipient's address, date of
  // birth, emergency contact and photo, so decrypting it is PII-tier, not an
  // ordinary admin field (same rule as the order page). An ADMIN here only needs
  // the tracking page refreshed, so revalidatePath("/track") covers that without
  // handing out the plaintext. recipientTokenHash is not selected and cannot
  // help anyway: revalidatePath() takes a path, not a cache key.
  if (hasPIIAccess(actor.role)) {
    const trackRaw = await revealRecipientToken(order.recipientToken);
    if (trackRaw) revalidatePath(`/track/${trackRaw}`);
  } else {
    revalidatePath("/track");
  }
  revalidatePath("/admin/orders");

  if (shippingError) {
    return {
      error:
        "Shipment saved, but the order could not be moved to shipping. The recipient has been emailed — retry the state change from the order page.",
    };
  }
  return {
    ok: advancedToShipping
      ? "Shipment added and order moved to shipping."
      : "Shipment added.",
  };
}
