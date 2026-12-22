"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  generateApiKeyWithExpiry,
  getCurrentUserWithRole,
  hasPIIAccess,
  hasRole,
} from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { verifyYSWSAccess } from "@/lib/ysws-context";
import { auditLog } from "@/lib/audit";
import { deliverOrderEmail, type OrderEmailOutcome } from "@/lib/services/email.service";
import { newRecipientToken, storeRecipientToken } from "@/lib/recipient-token";

const createOrderSchema = z.object({
  recipientEmail: z.string().email("Enter a valid email"),
  recipientName: z.string().trim().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  note: z.string().trim().max(300, "Note is too long").optional(),
  yswsId: z.string().nullable().optional(),
});

export type OrderFormState = { error?: string; ok?: boolean } | undefined;

export async function createOrderAction(
  _prev: OrderFormState,
  formData: FormData
): Promise<OrderFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/dashboard");
  if (!hasRole(user.role, "ORGANIZER")) {
    return { error: "Only organizers can create passport orders." };
  }

  const membership = await prisma.orgMember.findFirst({
    where: { userId: user.id },
    orderBy: { id: "asc" },
  });
  if (!membership) return { error: "You are not an organizer for any org." };

  const parsed = createOrderSchema.safeParse({
    recipientEmail: formData.get("recipientEmail") || undefined,
    recipientName: formData.get("recipientName"),
    note: formData.get("note") || undefined,
    yswsId: formData.get("yswsId") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid order." };
  }

  let yswsId = parsed.data.yswsId;
  if (!yswsId) {
    const ysws = await prisma.ySWS.findFirst({
      where: { orgId: membership.orgId, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (!ysws) {
      return { error: "No YSWS found for this organization" };
    }
    yswsId = ysws.id;
  }

  const access = await verifyYSWSAccess(user.id, yswsId);
  if (!access) return { error: "You do not have access to this YSWS." };
  const { orgId, yswsId: finalYswsId } = access;

  const email = parsed.data.recipientEmail.toLowerCase().trim();
  const linkedUser = await prisma.user.findUnique({ where: { email } });

  const token = await newRecipientToken();

  const order = await prisma.passportOrder.create({
    data: {
      orgId,
      yswsId: finalYswsId,
      totalQuantity: 1,
      currentState: "AWAITING_RECIPIENT_DETAILS",
      status: "PENDING",
      note: parsed.data.note ?? null,
      createdFrom: "dashboard",
      recipientName: parsed.data.recipientName,
      recipientEmail: email,
      createdByUserId: linkedUser?.id ?? null,
      recipients: {
        create: {
          email,
          name: parsed.data.recipientName,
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
    actor: user.id,
    actorType: "ORGANIZER",
    afterValue: { recipientEmail: email },
    description: `Order created from dashboard`,
  });

  revalidatePath("/dashboard");
  return { ok: true };
}

export type ApiKeyFormState = { error?: string; ok?: string } | undefined;

export async function regenerateApiKeyAction(
  _prev: ApiKeyFormState,
  formData: FormData
): Promise<ApiKeyFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/dashboard");
  if (!hasRole(user.role, "ORGANIZER")) {
    return { error: "Only organizers can manage API keys." };
  }

  const keyQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.keyRotation);
  if (!keyQuota.allowed) return { error: "Too many attempts. Try again later." };

  const orgId = formData.get("orgId");
  const yswsId = formData.get("yswsId");

  if (typeof orgId !== "string" || !orgId) {
    return { error: "Missing org." };
  }

  const isAdmin = hasRole(user.role, "ADMIN");
  const membership = isAdmin
    ? true
    : await prisma.orgMember.findUnique({
        where: { orgId_userId: { orgId, userId: user.id } },
      });
  if (!membership) return { error: "You are not a member of this org." };

  const yswsIdStr = typeof yswsId === "string" ? yswsId : null;
  if (!yswsIdStr) {
    return { error: "Missing YSWS." };
  }

  const access = await verifyYSWSAccess(user.id, yswsIdStr);
  if (!access || access.orgId !== orgId) return { error: "You are not authorized for this YSWS." };

  const apiKeyData = await generateApiKeyWithExpiry();

  const ysws = await prisma.ySWS.findUnique({
    where: { id: yswsIdStr },
  });
  if (!ysws || ysws.orgId !== orgId || ysws.id !== access.yswsId) return { error: "YSWS not found." };

  await prisma.ySWS.update({
    where: { id: ysws.id },
    data: {
      apiKeyHash: apiKeyData.hash,
      apiKeyPrefix: apiKeyData.prefix,
      apiKeyDisplay: apiKeyData.display,
      apiKeyExpiresAt: apiKeyData.expiresAt,
      apiKeyScopes: apiKeyData.scopes,
    },
  });

  await auditLog({
    entityType: "YSWS",
    entityId: ysws.id,
    action: "API_KEY_REGENERATED",
    actor: user.id,
    actorType: "ORGANIZER",
    afterValue: { apiKeyDisplay: apiKeyData.display },
    description: `API key rotated for ${ysws.name}`,
  });

  revalidatePath("/dashboard");
  return { ok: apiKeyData.key };
}

export type IssuePassportState = { error?: string; ok?: string } | undefined;

const issuePassportSchema = z.object({
  recipientName: z.string().trim().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  recipientEmail: z.string().trim().email("Enter a valid email"),
  note: z.string().trim().max(300, "Note is too long").optional(),
});

export async function issuePassportAction(
  _prev: IssuePassportState,
  formData: FormData
): Promise<IssuePassportState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/dashboard");
  if (!hasRole(user.role, "ORGANIZER")) {
    return { error: "Only organizers can issue passports." };
  }

  const membership = await prisma.orgMember.findFirst({
    where: { userId: user.id },
    orderBy: { id: "asc" },
  });
  if (!membership) return { error: "You are not an organizer for any org." };

  const parsed = issuePassportSchema.safeParse({
    recipientName: formData.get("recipientName"),
    recipientEmail: formData.get("recipientEmail") || undefined,
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const email = parsed.data.recipientEmail.toLowerCase().trim();
  const linkedUser = await prisma.user.findUnique({ where: { email } });

  const ysws = await prisma.ySWS.findFirst({
    where: { orgId: membership.orgId, isActive: true },
  });
  if (!ysws) return { error: "No YSWS found for this org." };

  const access = await verifyYSWSAccess(user.id, ysws.id);
  if (!access) return { error: "You do not have access to this YSWS." };

  const token = await newRecipientToken();

  const order = await prisma.passportOrder.create({
    data: {
      orgId: access.orgId,
      yswsId: access.yswsId,
      totalQuantity: 1,
      currentState: "AWAITING_RECIPIENT_DETAILS",
      status: "PENDING",
      note: parsed.data.note ?? null,
      createdByUserId: linkedUser?.id ?? null,
      createdFrom: "dashboard",
      recipientName: parsed.data.recipientName,
      recipientEmail: email,
      recipients: {
        create: {
          email,
          name: parsed.data.recipientName,
          userId: linkedUser?.id ?? null,
        },
      },
    },
  });
  await storeRecipientToken(order.id, token);

  await prisma.orderEvent.create({
    data: {
      orderId: order.id,
      eventType: "ORDER_CREATED" as const,
      status: "PENDING" as const,
      newState: "AWAITING_RECIPIENT_DETAILS" as const,
      actor: user.id,
      actorType: "ORGANIZER" as const,
      description: `Passport order created for ${email}`,
    },
  });

  await deliverOrderEmail(order.id, "created");

  revalidatePath("/dashboard");
  return { ok: "Passport order created. We will be in touch." };
}

export type SubmitRecipientDetailsState = { error?: string; ok?: string } | undefined;

const submitRecipientDetailsSchema = z.object({
  recipientName: z.string().trim().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  recipientEmail: z
    .string()
    .trim()
    .email("Enter a valid email")
    .optional()
    .or(z.literal("")),
  note: z.string().trim().max(300, "Note is too long").optional(),
});

export async function submitRecipientDetailsAction(
  _prev: SubmitRecipientDetailsState,
  formData: FormData
): Promise<SubmitRecipientDetailsState> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: "You must be signed in." };
  if (!hasRole(user.role, "ORGANIZER")) {
    return { error: "Only organizers can manage passport orders." };
  }

  const orderId = formData.get("orderId");
  if (typeof orderId !== "string" || !orderId) return { error: "Missing order ID." };

  const order = await prisma.passportOrder.findUnique({
    where: { id: orderId },
    include: { org: true, ysws: true },
  });
  if (!order) return { error: "Order not found." };

  const access = await verifyYSWSAccess(user.id, order.yswsId);
  if (!access || access.orgId !== order.orgId) {
    await auditLog({
      entityType: "PassportOrder",
      entityId: orderId,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      actor: user.id,
      actorType: "ORGANIZER",
      description: `Unauthorized attempt to submit recipient details for order ${orderId}`,
    });
    return { error: "You do not have access to this order." };
  }

  const parsed = submitRecipientDetailsSchema.safeParse({
    recipientName: formData.get("recipientName"),
    recipientEmail: formData.get("recipientEmail") || undefined,
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid details." };
  }

  const email = parsed.data.recipientEmail?.toLowerCase().trim() || order.recipientEmail;
  const name = parsed.data.recipientName || order.recipientName;

  if (order.currentState !== "AWAITING_RECIPIENT_DETAILS") {
    return { error: "This order is no longer awaiting recipient details." };
  }

  const status = email ? "CONFIRMED" : "PENDING";
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.passportOrder.updateMany({
      where: {
        id: orderId,
        orgId: access.orgId,
        yswsId: access.yswsId,
        currentState: "AWAITING_RECIPIENT_DETAILS",
        status: order.status,
      },
      data: {
        recipientName: name,
        recipientEmail: email,
        currentState: "RECIPIENT_DETAILS_RECEIVED",
        status,
      },
    });
    if (result.count !== 1) return false;

    await tx.orderEvent.create({
      data: {
        orderId,
        eventType: "RECIPIENT_DETAILS_SUBMITTED",
        status,
        previousState: "AWAITING_RECIPIENT_DETAILS",
        newState: "RECIPIENT_DETAILS_RECEIVED",
        actor: user.id,
        actorType: "ORGANIZER",
        description: `Recipient details submitted for order ${orderId}`,
      },
    });
    return true;
  });
  if (!updated) {
    return { error: "This order changed while submitting details. Refresh and try again." };
  }

  if (email) {
    await deliverOrderEmail(orderId, "details");
  }

  revalidatePath("/dashboard");
  return { ok: "Recipient details received. Passport is now being prepared." };
}

const newLinkEmailNotes: Record<OrderEmailOutcome, string> = {
  sent: "The recipient has been emailed a fresh link.",
  queued: "The email with the fresh link is waiting to be sent.",
  failed: "The email with the fresh link could not be sent. The old link no longer works, so try again later.",
  skipped: "No email was sent. Check that this order has a recipient email.",
};

export type RegenerateTrackingTokenState = { error?: string; ok?: string } | undefined;

export async function regenerateTrackingTokenAction(
  _prev: RegenerateTrackingTokenState,
  formData: FormData
): Promise<RegenerateTrackingTokenState> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: "You must be signed in." };
  if (!hasRole(user.role, "ORGANIZER")) {
    return { error: "Only organizers can manage passport orders." };
  }

  const tokenQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.keyRotation);
  if (!tokenQuota.allowed) return { error: "Too many attempts. Try again later." };

  const orderId = formData.get("orderId");
  if (typeof orderId !== "string" || !orderId) return { error: "Missing order ID." };

  const order = await prisma.passportOrder.findUnique({
    where: { id: orderId },
    include: { org: true, ysws: true },
  });
  if (!order) return { error: "Order not found." };

  const access = await verifyYSWSAccess(user.id, order.yswsId);
  if (!access || access.orgId !== order.orgId) {
    await auditLog({
      entityType: "PassportOrder",
      entityId: orderId,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      actor: user.id,
      actorType: "ORGANIZER",
      description: `Unauthorized attempt to regenerate tracking token for order ${orderId}`,
    });
    return { error: "You do not have access to this order." };
  }

  const token = await newRecipientToken();
  await storeRecipientToken(orderId, token);

  await auditLog({
    entityType: "PassportOrder",
    entityId: orderId,
    action: "TRACKING_TOKEN_REGENERATED",
    actor: user.id,
    actorType: "ORGANIZER",
    description: `Tracking token regenerated`,
  });

  // The new token is delivered to the recipient by email; echoing it back would
  // let an organizer read the recipient's address, photo and emergency contact
  // through /recipient/<token>, so only superadmins see it.
  const note = newLinkEmailNotes[await deliverOrderEmail(orderId, "created", { resend: true })];

  revalidatePath("/dashboard");
  if (hasPIIAccess(user.role)) {
    return { ok: `Tracking token regenerated: ${token.raw} ${note}` };
  }
  return { ok: `Tracking token regenerated. ${note}` };
}