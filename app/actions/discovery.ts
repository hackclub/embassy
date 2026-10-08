"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { unstable_update } from "@/auth";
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
        message: "Tell us where. A few words is enough.",
      });
    }
  });

export type DiscoveryFormState = { error?: string; ok?: string } | undefined;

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
  // Mint a fresh session cookie before the client navigates: the proxy gate
  // reads discoverySource from the session, and the browser's cookie still
  // carries the pre-answer null. Without this refresh the client has to win a
  // race between its own session update and the navigation timer, and losing
  // it bounces /me back to /welcome in a loop. Best-effort: if the refresh
  // fails the answer is still saved, and both the proxy (which re-reads the
  // row on every request) and the welcome page (which re-checks it) converge.
  try {
    await unstable_update({});
  } catch {
    // Fall through to { ok }: navigation fallbacks in the form still apply.
  }
  return { ok: "Saved." };
}
