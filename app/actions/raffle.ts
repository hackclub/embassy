"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import {
  createRaffleDraw,
  discardRaffleDraw,
  publishRaffleDraw,
} from "@/lib/services/raffle.service";
import type { AdminFormState } from "./admin";

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/raffle");
  if (!hasRole(actor.role, "ADMIN")) {
    throw new Error("Admins and superadmins can run the streak raffle.");
  }
  return actor;
}

function toState(error: string): AdminFormState {
  return { error };
}

/** Draws a weighted winner and stores it as an unpublished draft for review. */
export async function drawRaffleAction(): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return toState(e instanceof Error ? e.message : "Not allowed.");
  }
  try {
    const existing = await prisma.raffleDraw.findFirst({
      where: { publishedAt: null },
      select: { id: true },
    });
    if (existing) {
      return toState(
        "A draft draw is already waiting for review — publish or discard it first.",
      );
    }
    const draw = await createRaffleDraw(actor.id);
    await auditLog({
      entityType: "RaffleDraw",
      entityId: draw.id,
      action: "RAFFLE_DRAWN",
      actor: actor.id,
      actorType: "ADMIN",
      description: `Streak raffle drawn: ${draw.winnerName} (${draw.winnerTickets} tickets) out of ${draw.totalTickets}.`,
    });
    revalidatePath("/admin/raffle");
    return { ok: `Winner drawn: ${draw.winnerName}. Verify below, then publish.` };
  } catch (e) {
    return toState(e instanceof Error ? e.message : "Draw failed.");
  }
}

const idSchema = z.object({ id: z.string().min(1) });

/** Publishes a verified draft: it appears on the leaderboard page. */
export async function publishRaffleAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return toState(e instanceof Error ? e.message : "Not allowed.");
  }
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return toState("Invalid draw.");
  try {
    const draw = await publishRaffleDraw(parsed.data.id);
    await auditLog({
      entityType: "RaffleDraw",
      entityId: draw.id,
      action: "RAFFLE_PUBLISHED",
      actor: actor.id,
      actorType: "ADMIN",
      description: `Streak raffle winner published: ${draw.winnerName}.`,
    });
    revalidatePath("/admin/raffle");
    revalidatePath("/me/leaderboard");
    return { ok: `Winner published: ${draw.winnerName}.` };
  } catch {
    return toState("That draw is already published or no longer exists.");
  }
}

/** Discards an unpublished draft (e.g. the winner fails verification). */
export async function discardRaffleAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return toState(e instanceof Error ? e.message : "Not allowed.");
  }
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return toState("Invalid draw.");
  try {
    const draw = await discardRaffleDraw(parsed.data.id);
    await auditLog({
      entityType: "RaffleDraw",
      entityId: draw.id,
      action: "RAFFLE_DISCARDED",
      actor: actor.id,
      actorType: "ADMIN",
      description: `Unpublished raffle draft discarded (winner was ${draw.winnerName}).`,
    });
    revalidatePath("/admin/raffle");
    return { ok: "Draft discarded — run the raffle again for a fresh draw." };
  } catch {
    return toState("That draw is already published or no longer exists.");
  }
}
