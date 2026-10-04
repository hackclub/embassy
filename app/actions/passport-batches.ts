"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUserWithRole, hasPIIAccess, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { ORDER_TRANSITIONS } from "@/lib/constants";
import { updateOrderState, InvalidOrderTransitionError } from "@/lib/services/order.service";
import {
  createPassportBatch,
  deletePassportBatch,
  passportOrdersInBatch,
} from "@/lib/order-batches";
import { toCsv } from "@/lib/csv";

export type PassportBatchState = { error?: string; ok?: string } | undefined;

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/batches");
  return hasRole(actor.role, "ADMIN") ? actor : null;
}

function revalidate() {
  revalidatePath("/admin/batches");
  revalidatePath("/admin/orders");
}

/** Piles the selected passport orders into a new randomly named batch. */
export async function createPassportBatchAction(
  _prev: PassportBatchState,
  formData: FormData,
): Promise<PassportBatchState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const ids = formData.getAll("orderId").filter((v): v is string => typeof v === "string" && v.length > 0);
  const rawName = formData.get("batchName");
  const name =
    typeof rawName === "string" && rawName.trim()
      ? rawName.trim().slice(0, 60)
      : undefined;
  try {
    const batch = await createPassportBatch(ids, name);
    await auditLog({
      entityType: "OrderBatch",
      entityId: batch.id,
      action: "ORDER_BATCH_CREATED",
      actor: actor.id,
      actorType: "ADMIN",
      afterValue: { name: batch.name, kind: "passport", orderIds: ids },
      description: `Created passport batch ${batch.name} with ${ids.length} orders.`,
    });
    revalidate();
    return { ok: `Batched ${ids.length} orders as ${batch.name}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't create the batch." };
  }
}

export async function deletePassportBatchAction(
  _prev: PassportBatchState,
  formData: FormData,
): Promise<PassportBatchState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const batchId = formData.get("batchId");
  if (typeof batchId !== "string" || !batchId) return { error: "Missing batch." };
  try {
    const { name, released } = await deletePassportBatch(batchId);
    await auditLog({
      entityType: "OrderBatch",
      entityId: batchId,
      action: "ORDER_BATCH_DELETED",
      actor: actor.id,
      actorType: "ADMIN",
      description: `Deleted passport batch ${name}, released ${released} orders.`,
    });
    revalidate();
    return { ok: `Deleted ${name}, ${released} orders released.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't delete the batch." };
  }
}

const stateSchema = z.enum(ORDER_TRANSITIONS);

/**
 * Moves every order in a batch to one state. Each order goes through the same
 * transition service as the single-order form, so an illegal jump is rejected
 * per order rather than corrupting the batch.
 */
export async function updateBatchStateAction(
  _prev: PassportBatchState,
  formData: FormData,
): Promise<PassportBatchState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const batchId = formData.get("batchId");
  if (typeof batchId !== "string" || !batchId) return { error: "Missing batch." };
  const rawState = formData.get("currentState");
  const parsed = stateSchema.safeParse(rawState);
  if (!parsed.success) return { error: "Pick a valid state." };
  const target = parsed.data;
  if (target === "CANCELLED" && !hasRole(actor.role, "SUPERADMIN")) {
    return { error: "Only superadmins can cancel orders." };
  }

  const orders = await passportOrdersInBatch(batchId);
  if (orders.length === 0) return { error: "That batch has no orders." };

  let moved = 0;
  const skipped: string[] = [];
  for (const order of orders) {
    if (order.currentState === target) {
      skipped.push(order.id);
      continue;
    }
    try {
      await updateOrderState({
        orderId: order.id,
        newState: target,
        actor: actor.id,
        actorType: "ADMIN",
        description: `Batch state change to ${target}`,
      });
      await auditLog({
        entityType: "PassportOrder",
        entityId: order.id,
        action: "ORDER_STATE_CHANGED",
        actor: actor.id,
        actorType: "ADMIN",
        beforeValue: { currentState: order.currentState },
        afterValue: { currentState: target, batchId },
        description: `State changed to ${target} via batch`,
      });
      moved++;
    } catch (e) {
      if (e instanceof InvalidOrderTransitionError) {
        skipped.push(order.id);
        continue;
      }
      return {
        error: `Stopped after ${moved} of ${orders.length}: ${e instanceof Error ? e.message : "update failed"}.`,
      };
    }
  }

  revalidate();
  const label = target.replaceAll("_", " ").toLowerCase();
  if (moved === 0) {
    return { error: `No orders moved. ${skipped.length} can't go to ${label} from where they are.` };
  }
  return {
    ok:
      skipped.length > 0
        ? `${moved} orders moved to ${label}, ${skipped.length} skipped (already there, or not a legal jump).`
        : `${moved} orders moved to ${label}.`,
  };
}

/**
 * CSV of the batch's recipients, returned as text for the client to download.
 * Emails are recipient PII, so this is an admin-gated explicit export rather
 * than anything the list view renders by default.
 */
export async function exportBatchEmailsAction(
  _prev: PassportBatchState,
  formData: FormData,
): Promise<{ error?: string; ok?: string; csv?: string }> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const batchId = formData.get("batchId");
  if (typeof batchId !== "string" || !batchId) return { error: "Missing batch." };
  const orders = await passportOrdersInBatch(batchId);
  if (orders.length === 0) return { error: "That batch has no orders." };
  // `recipientName` is the legal name a passport is issued in, and this is a
  // bulk export that leaves the app as a file. Emails are operational and stay
  // at admin tier; the name column is SUPERADMIN-only. Emitting the header
  // conditionally keeps the two CSVs honest about their own shape rather than
  // shipping a column of blanks.
  const canViewPII = hasPIIAccess(actor.role);
  const rows: string[][] = [
    canViewPII
      ? ["email", "name", "order_id", "state"]
      : ["email", "order_id", "state"],
    ...orders.map((o) =>
      canViewPII
        ? [o.recipientEmail ?? "", o.recipientName ?? "", o.id, o.currentState]
        : [o.recipientEmail ?? "", o.id, o.currentState],
    ),
  ];
  await auditLog({
    entityType: "OrderBatch",
    entityId: batchId,
    action: "ORDER_BATCH_EMAILS_EXPORTED",
    actor: actor.id,
    actorType: "ADMIN",
    description: `Exported ${orders.length} recipient emails for batch ${batchId}.`,
  });
  // LF, as this export has always emitted; `recipientName` is free text from an
  // unauthenticated token holder, so the encoder also has to neutralise cells
  // Excel would evaluate as a formula (see lib/csv.ts).
  return { csv: toCsv(rows, { eol: "\n" }) };
}