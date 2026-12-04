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
import { attachFailureMessage, attachReferral } from "@/lib/referrals";

const discoverySchema = z
  .object({
    source: z.enum(DISCOVERY_SOURCES, "Pick one option."),
    detail: z.string().trim().max(DISCOVERY_DETAIL_MAX_LENGTH).optional(),
    referralCode: z
      .string()
      .trim()
      .max(200, "That referral code is too long.")
      .optional(),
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
    referralCode: formData.get("referralCode") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Pick one option." };
  }
  // codes are only taken during onboarding, before the user has a link anyone could have used
  const current = await prisma.user.findUnique({
    where: { id: user.id },
    select: { discoverySource: true },
  });
  const alreadyWelcomed = Boolean(current?.discoverySource);
  if (
    parsed.data.source === "friend" &&
    parsed.data.referralCode &&
    !alreadyWelcomed
  ) {
    const referral = await attachReferral({
      referredUserId: user.id,
      code: parsed.data.referralCode,
    });
    const referralError = referral.attached
      ? null
      : attachFailureMessage(referral.reason);
    if (referralError) return { error: referralError };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      discoverySource: parsed.data.source,
      discoveryDetail:
        parsed.data.source === "other" ? (parsed.data.detail ?? null) : null,
    },
  });
  try {
    await unstable_update({});
  } catch {
  }
  return { ok: "Saved." };
}
