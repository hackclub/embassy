"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import {
  createBatch,
  deleteBatch,
  setOrderBatch,
} from "@/lib/order-batches";

export type BatchFormState = { error?: string; ok?: string } | undefined;

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop/fulfillment");
  return hasRole(actor.role, "ADMIN") ? actor : null;
}

function revalidateBatches() {
  revalidatePath("/admin/shop/fulfillment");
}

const cuidList = z.array(z.string().min(1)).min(1, "Select at least one order.");

/** Piles the selected orders into a new randomly named batch. */
export async function createBatchAction(
  _prev: BatchFormState,
  formData: FormData,
): Promise<BatchFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const parsed = cuidList.safeParse(
    formData.getAll("orderId").filter((v) => typeof v === "string"),
  );
  if (!parsed.success) return { error: "Select at least one order." };
  const rawName = formData.get("batchName");
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 60) : undefined;
  try {
    const batch = await createBatch(parsed.data, name);
    await auditLog({
      entityType: "OrderBatch",
      entityId: batch.id,
      action: "ORDER_BATCH_CREATED",
      actor: actor.id,
      actorType: "ADMIN",
      afterValue: { name: batch.name, orderIds: parsed.data },
      description: `Created batch ${batch.name} with ${parsed.data.length} orders.`,
    });
    revalidateBatches();
    return { ok: `Batched ${parsed.data.length} orders as ${batch.name}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't create the batch." };
  }
}

/** Moves one order into a batch, or out with an empty batch id. */
export async function setOrderBatchAction(
  _prev: BatchFormState,
  formData: FormData,
): Promise<BatchFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const orderId = formData.get("orderId");
  const rawBatch = formData.get("batchId");
  if (typeof orderId !== "string" || !orderId) return { error: "Missing order." };
  const batchId = typeof rawBatch === "string" && rawBatch ? rawBatch : null;
  try {
    await setOrderBatch(orderId, batchId);
    revalidateBatches();
    return { ok: batchId ? "Order moved into the batch." : "Order removed from its batch." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't move the order." };
  }
}

/** Deletes a batch, its orders stay put, unlinked. */
export async function deleteBatchAction(
  _prev: BatchFormState,
  formData: FormData,
): Promise<BatchFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };
  const batchId = formData.get("batchId");
  if (typeof batchId !== "string" || !batchId) return { error: "Missing batch." };
  try {
    const { name, released } = await deleteBatch(batchId);
    await auditLog({
      entityType: "OrderBatch",
      entityId: batchId,
      action: "ORDER_BATCH_DELETED",
      actor: actor.id,
      actorType: "ADMIN",
      description: `Deleted batch ${name}, released ${released} orders.`,
    });
    revalidateBatches();
    return { ok: `Deleted ${name}, ${released} orders released.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't delete the batch." };
  }
}
