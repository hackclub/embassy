"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import { generateApiKeyWithHash, getCurrentUserWithRole, hasPIIAccess, hasRole, isOrgMember, isSuperadminEmail } from "@/lib/org";
import { getZineBonusEnabled, setZineBonusEnabled } from "@/lib/appSettings";
import { auditLog } from "@/lib/audit";
import { isBypassUser } from "@/lib/bypass";
import { newRecipientToken, storeRecipientToken } from "@/lib/recipient-token";
import { adjustCredits } from "@/lib/services/credits.service";
import { deliverOrderEmail, processEmailQueue } from "@/lib/services/email.service";
import { isAirtableConfigured } from "@/lib/airtable";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { syncAllToAirtable } from "@/lib/airtable-sync";
import { captureAPIError } from "@/lib/sentry";
import { MAX_CREDIT_ADJUSTMENT } from "@/lib/constants";
import type { Role } from "../../generated/prisma/client";

const addOrganizerSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  orgName: z.string().trim().min(2, "Org name is too short").max(60, "Org name is too long"),
  orgSlug: z
    .string()
    .trim()
    .min(2, "Slug is too short")
    .max(40, "Slug is too long")
    .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers and dashes"),
  description: z.string().trim().max(300).optional(),
});

export type AdminFormState = { error?: string; ok?: string } | undefined;

export async function addOrganizerAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can register organizers." };
  }

  const parsed = addOrganizerSchema.safeParse({
    email: formData.get("email"),
    orgName: formData.get("orgName"),
    orgSlug: formData.get("orgSlug"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (!user) {
    return { error: "No account found with that email. Ask them to sign in once first." };
  }

  const slug = parsed.data.orgSlug;
  try {
    await prisma.$transaction(async (tx) => {
      const existingOrg = await tx.org.findUnique({
        where: { slug },
        select: { id: true },
      });

      if (existingOrg) {
        if (actor.role !== "SUPERADMIN" && !isSuperadminEmail(actor.email)) {
          const membership = await tx.orgMember.findUnique({
            where: { orgId_userId: { orgId: existingOrg.id, userId: actor.id } },
            select: { role: true },
          });
          if (!membership || membership.role !== "OWNER") {
            throw new Error(
              "You can only add organizers to an org you own (or as a superadmin).",
            );
          }
        }
      }

      const org =
        existingOrg ??
        (await tx.org.create({
          data: {
            name: parsed.data.orgName,
            slug,
            description: parsed.data.description ?? null,
          },
        }));

      if (existingOrg) {
        await tx.orgMember.upsert({
          where: { orgId_userId: { orgId: org.id, userId: user.id } },
          create: { orgId: org.id, userId: user.id, role: "ORGANIZER" },
          update: {},
        });
      } else {
        const apiKeyData = await generateApiKeyWithHash();

        await tx.ySWS.upsert({
          where: { slug },
          create: {
            name: parsed.data.orgName,
            slug,
            apiKeyHash: apiKeyData.hash,
            apiKeyPrefix: apiKeyData.prefix,
            apiKeyDisplay: apiKeyData.display,
            apiKeyExpiresAt: apiKeyData.expiresAt,
            apiKeyScopes: apiKeyData.scopes,
            isActive: true,
            orgId: org.id,
          },
          update: {},
        });

        await tx.orgMember.create({
          data: { orgId: org.id, userId: user.id, role: "OWNER" },
        });
      }
      const currentUser = await tx.user.findUnique({
        where: { id: user.id },
        select: { role: true, email: true },
      });
      const isSuperadmin = currentUser?.email ? isSuperadminEmail(currentUser.email) : false;
      const currentRole = currentUser?.role;
      if (currentRole === "PARTICIPANT" && !isSuperadmin) {
        await tx.user.update({
          where: { id: user.id },
          data: { role: "ORGANIZER" },
        });
      }
    });
  } catch (e) {
    if (e instanceof Error && "code" in e && (e as { code: string }).code === "P2002") {
      return { error: "That slug is already taken." };
    }
    if (e instanceof Error && e.message.startsWith("You can only add organizers")) {
      return { error: e.message };
    }
    return { error: "Something went wrong registering this organizer." };
  }

  await auditLog({
    entityType: "Org",
    entityId: slug,
    action: "ORGANIZER_REGISTERED",
    actor: actor.id,
    actorType: "ADMIN",
    description: `Registered ${parsed.data.email} as organizer of ${parsed.data.orgName} (${slug})`,
  });

  revalidatePath("/admin");
  return {
    ok: `Registered ${parsed.data.email} as an organizer of ${parsed.data.orgName}.`,
  };
}

const setRoleSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  role: z.enum(["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"]),
});

export async function setRoleAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "SUPERADMIN")) {
    return { error: "Only superadmins can change roles." };
  }

  const parsed = setRoleSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const target = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (!target) {
    return { error: "No account found with that email." };
  }

  const newRole = parsed.data.role as Role;
  const previousRole = target.role;

  const actorIsEnvSuper = isSuperadminEmail(actor.email);
  if (
    previousRole === "SUPERADMIN" &&
    newRole !== "SUPERADMIN" &&
    !isSuperadminEmail(target.email)
  ) {
    const otherSupers = await prisma.user.count({
      where: { role: "SUPERADMIN", id: { not: target.id } },
    });
    if (otherSupers === 0 && !actorIsEnvSuper) {
      return {
        error:
          "This is the last superadmin. Promote another account first so admin access isn't lost.",
      };
    }
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: target.id },
      data: { role: newRole },
    }),
    ...(hasRole(newRole, "ORGANIZER")
      ? []
      : [prisma.organizerYSWSMembership.deleteMany({ where: { userId: target.id } })]),
  ]);

  await auditLog({
    entityType: "User",
    entityId: target.id,
    action: "ROLE_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { role: previousRole },
    afterValue: { role: newRole },
    description: `Role changed: ${previousRole} → ${newRole} for ${parsed.data.email}`,
  });

  revalidatePath("/admin");
  revalidatePath(`/admin/users/${target.id}`);
  return { ok: `Set ${parsed.data.email} to ${newRole}.` };
}

const issuePassportSchema = z.object({
  orgId: z.string().min(1, "Choose an org"),
  recipientName: z.string().trim().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  recipientEmail: z.string().trim().email("Enter a valid email"),
  note: z.string().trim().max(300, "Note is too long").optional(),
});

export async function issuePassportAdminAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can trigger passport orders." };
  }

  const parsed = issuePassportSchema.safeParse({
    orgId: formData.get("orgId"),
    recipientName: formData.get("recipientName"),
    recipientEmail: formData.get("recipientEmail"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const org = await prisma.org.findUnique({
    where: { id: parsed.data.orgId },
  });
  if (!org) return { error: "That org does not exist." };

  if (actor.role !== "SUPERADMIN" && !isBypassUser(actor.id)) {
    const member = await isOrgMember(actor.id, org.id);
    if (!member) {
      return { error: "You do not have access to this org." };
    }
  }

  const email = parsed.data.recipientEmail.toLowerCase().trim();
  const canViewNames = hasPIIAccess(actor.role);
  const linkedUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, ...nameSelectFor(canViewNames) },
  });

  const ysws = await prisma.ySWS.findFirst({
    where: { orgId: org.id },
  });
  if (!ysws) return { error: "No YSWS found for this org." };

  const token = await newRecipientToken();

  const order = await prisma.passportOrder.create({
    data: {
      orgId: org.id,
      yswsId: ysws.id,
      totalQuantity: 1,
      currentState: "AWAITING_RECIPIENT_DETAILS",
      status: "PENDING",
      note: parsed.data.note ?? null,
      createdFrom: "admin",
      createdByUserId: linkedUser?.id ?? null,
      recipientName: parsed.data.recipientName.trim(),
      recipientEmail: email,
      recipients: {
        create: {
          email,
          name: parsed.data.recipientName.trim(),
          userId: linkedUser?.id ?? null,
        },
      },
    },
  });
  await storeRecipientToken(order.id, token);

  await deliverOrderEmail(order.id, "created");

  await auditLog({
    entityType: "PassportOrder",
    entityId: order.id,
    action: "ORDER_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { recipientEmail: email },
    description: `Passport order created`,
  });

  revalidatePath("/admin");
  revalidatePath("/dashboard");
  const linkedUserLabel = linkedUser
    ? viewerName(
        linkedUser,
        await slackNamesFor([linkedUser.slackId]),
        canViewNames,
        "that participant",
      )
    : null;
  return {
    ok: linkedUser
      ? `Order created for ${linkedUserLabel}.`
      : `Order created for ${parsed.data.recipientName} (${email}).`,
  };
}

const adjustCreditsSchema = z.object({
  userId: z.string().min(1, "Missing user"),
  amount: z
    .string()
    .trim()
    .regex(/^-?\d+$/, "Enter a whole number (positive to add, negative to remove)")
    .transform(Number)
    .refine(
      (n) => Math.abs(n) <= MAX_CREDIT_ADJUSTMENT,
      `Adjustments are capped at ${MAX_CREDIT_ADJUSTMENT} credits`
    ),
  description: z
    .string()
    .trim()
    .min(2, "Add a short note for the credit history")
    .max(200, "Note is too long"),
});

export async function adjustCreditsAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can adjust credits." };
  }

  const creditsQuota = await rateLimitIdentifier(`user:${actor.id}`, RATE_LIMITS.adminWrite);
  if (!creditsQuota.allowed) return { error: "Too many attempts. Try again later." };

  const parsed = adjustCreditsSchema.safeParse({
    userId: formData.get("userId"),
    amount: formData.get("amount"),
    description: formData.get("description"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const canViewNames = hasPIIAccess(actor.role);
  const target = await prisma.user.findUnique({
    where: { id: parsed.data.userId },
    select: { id: true, email: true, ...nameSelectFor(canViewNames) },
  });
  if (!target) return { error: "No account found with that id." };

  // Admins can spend credits themselves, so a self-grant is a conflict of interest.
  if (target.id === actor.id && !hasRole(actor.role, "SUPERADMIN")) {
    return { error: "You cannot adjust your own credits. Ask a superadmin." };
  }

  const { amount } = parsed.data;
  if (amount === 0) return { error: "Amount cannot be zero." };

  const sign = amount > 0 ? "+" : "";
  const note = `${actor.id}: ${parsed.data.description}`;

  try {
    await prisma.$transaction(async (tx) => {
      await adjustCredits(target.id, amount, note, tx);
      await auditLog(
        {
          entityType: "User",
          entityId: target.id,
          action: "CREDITS_ADJUSTED",
          actor: actor.id,
          actorType: "ADMIN",
          afterValue: { amount, reason: parsed.data.description },
          description: `${sign}${amount} credits to ${target.email}: ${parsed.data.description}`,
        },
        tx,
      );
    });
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "INSUFFICIENT_CREDITS") {
      return { error: "That would take the balance below zero." };
    }
    logger.error(
      { err: e instanceof Error ? e.message : String(e), userId: target.id, amount },
      "credit_adjustment_failed",
    );
    return { error: "Something went wrong adjusting credits." };
  }

  revalidatePath(`/admin/users/${target.id}`);
  revalidatePath("/admin/activity");
  const targetLabel = viewerName(
    target,
    await slackNamesFor([target.slackId]),
    canViewNames,
    "that account",
  );
  return {
    ok: `${sign}${amount} credits applied to ${targetLabel}.`,
  };
}
export async function syncAirtableAction(): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can sync Airtable." };
  }
  const syncQuota = await rateLimitIdentifier(`user:${actor.id}`, RATE_LIMITS.adminWrite);
  if (!syncQuota.allowed) return { error: "Too many attempts. Try again later." };
  if (!isAirtableConfigured()) {
    return { error: "Airtable is not configured (FEATURE_AIRTABLE/AIRTABLE_API_KEY/AIRTABLE_BASE_ID)." };
  }

  const results = await syncAllToAirtable();
  const failed = results.filter((r) => r.error);
  for (const f of failed) {
    captureAPIError(new Error(f.error ?? "sync failed"), {
      endpoint: "admin/sync-airtable",
      method: "POST",
    });
  }

  const changed = results.reduce((sum, r) => sum + r.created + r.updated + r.deleted, 0);
  if (failed.length > 0) {
    return {
      error: `Synced ${results.length - failed.length}/${results.length} tables, then ${failed.length} failed (${failed[0]?.error}).`,
    };
  }
  return { ok: `Mirrored ${results.length} tables to Airtable (${changed} rows changed).` };
}

export async function processEmailQueueAction(): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can run the email queue." };
  }
  if ((process.env.FEATURE_EMAIL ?? "false") !== "true") {
    return { error: "Email sending is disabled (FEATURE_EMAIL=true to enable)." };
  }
  const { sent, failed } = await processEmailQueue();
  if (sent === 0 && failed === 0) {
    return { ok: "Email queue is empty." };
  }
  return { ok: `Email queue: ${sent} sent, ${failed} failed.` };
}

export async function setZineBonusEnabledAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin");
  if (!hasRole(actor.role, "ADMIN")) {
    return { error: "Admins and superadmins can change this setting." };
  }
  const enabled = formData.get("enabled") === "true";
  const before = await getZineBonusEnabled();
  await setZineBonusEnabled(enabled);
  await auditLog({
    entityType: "AppSetting",
    entityId: "default",
    action: "ZINE_BONUS_SETTING_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { zineBonusEnabled: before },
    afterValue: { zineBonusEnabled: enabled },
    description: enabled ? "Turned zine bonus payouts on" : "Turned zine bonus payouts off",
  });
  revalidatePath("/admin");
  return { ok: enabled ? "Zine bonus payouts are on." : "Zine bonus payouts are off." };
}
