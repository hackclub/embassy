"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import {
  DISCOVERY_DETAIL_MAX_LENGTH,
  DISCOVERY_SOURCES,
} from "@/lib/constants";

const discoverySchema = z
  .object({
    source: z.enum(DISCOVERY_SOURCES, "Pick one option."),
    detail: z.string().trim().max(DISCOVERY_DETAIL_MAX_LENGTH).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.source === "other" && !value.detail) {
      ctx.addIssue({
        code: "custom",
        path: ["detail"],
        message: "Tell us where — a few words is enough.",
      });
    }
  });

export type DiscoveryFormState = { error?: string; ok?: string } | undefined;

/**
 * Saves the welcome answer. Idempotent by design: re-answering overwrites,
 * and a non-"other" source always clears a stale detail.
 */
export async function saveDiscoveryAction(
  _prev: DiscoveryFormState,
  formData: FormData,
): Promise<DiscoveryFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=%2Fwelcome");
  const parsed = discoverySchema.safeParse({
    source: formData.get("source"),
    detail: formData.get("detail") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Pick one option." };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      discoverySource: parsed.data.source,
      discoveryDetail:
        parsed.data.source === "other" ? (parsed.data.detail ?? null) : null,
    },
  });
  return { ok: "Saved." };
}
