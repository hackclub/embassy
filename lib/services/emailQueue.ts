import { prisma } from "../prisma";
import { auditLog } from "../audit";
import { getRequestId } from "../request-id";
import { getProvider } from "../email/send";
import { revealRecipientToken } from "../recipient-token";
import type { EventType } from "../../generated/prisma/enums";
import {
  generateDeliveredEmail,
  generateDetailsReceivedEmail,
  generateOrderCreatedEmail,
  generateShippedEmail,
  type EmailTemplate,
} from "./emailTexts";

export function emailFeatureEnabled(): boolean {
  return (process.env.FEATURE_EMAIL ?? "false") === "true";
}

export async function createEmailDelivery(input: {
  orderId: string;
  recipientEmail: string;
  eventType: EventType;
  status: "sent" | "failed" | "retrying" | "pending";
  attempts?: number;
  errorMessage?: string;
}) {
  return prisma.emailDelivery.create({
    data: {
      orderId: input.orderId,
      recipientEmail: input.recipientEmail,
      eventType: input.eventType,
      status: input.status,
      attempts: input.attempts ?? 0,
      errorMessage: input.errorMessage ?? null,
    },
  });
}

export async function updateEmailDeliveryStatus(
  id: string,
  status: "sent" | "failed" | "retrying" | "pending",
  errorMessage?: string
) {
  return prisma.emailDelivery.update({
    where: { id },
    data: {
      status,
      attempts: { increment: 1 },
      lastAttemptAt: new Date(),
      sentAt: status === "sent" ? new Date() : undefined,
      errorMessage: errorMessage ?? null,
    },
  });
}

// a row still marked as sending after this long belongs to a run that died
const sendingTimeoutMs = 10 * 60 * 1000;

export async function getPendingEmails(limit = 50) {
  const abandonedBefore = new Date(Date.now() - sendingTimeoutMs);
  return prisma.emailDelivery.findMany({
    where: {
      OR: [{ status: "pending" }, { status: "retrying", lastAttemptAt: { lt: abandonedBefore } }],
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
}

export async function getFailedEmails(limit = 50) {
  return prisma.emailDelivery.findMany({
    where: { status: "failed", attempts: { lt: 3 } },
    orderBy: { lastAttemptAt: { sort: "asc", nulls: "first" } },
    take: limit,
  });
}

// the admin button and the script can run at once, so a row is taken before it is sent
async function claimEmail(email: { id: string; status: string; lastAttemptAt: Date | null }) {
  const { count } = await prisma.emailDelivery.updateMany({
    where: { id: email.id, status: email.status, lastAttemptAt: email.lastAttemptAt },
    data: { status: "retrying", lastAttemptAt: new Date() },
  });
  return count === 1;
}

export async function processEmailQueue(): Promise<{ sent: number; failed: number }> {
  if (!emailFeatureEnabled()) return { sent: 0, failed: 0 };

  const [pending, failedRows] = await Promise.all([
    getPendingEmails(10),
    getFailedEmails(10),
  ]);
  const queue = [...pending, ...failedRows];
  let sent = 0;
  let failed = 0;

  for (const email of queue) {
    if (!(await claimEmail(email))) continue;
    try {
      const order = email.orderId
        ? await prisma.passportOrder.findUnique({
            where: { id: email.orderId },
            include: {
              ysws: { select: { name: true } },
              org: { select: { name: true } },
              shipments: { orderBy: { createdAt: "desc" }, take: 1 },
            },
          })
        : null;

      const rawToken = await revealRecipientToken(order?.recipientToken);
      let tpl: EmailTemplate | null = null;
      if (order?.recipientEmail && rawToken) {
        const yswsName = order.ysws?.name ?? order.org?.name ?? "Hack Club";
        if (email.eventType === "ORDER_CREATED") {
          tpl = generateOrderCreatedEmail({
            id: order.id,
            recipientName: order.recipientName,
            recipientToken: rawToken,
            yswsName,
            orgName: order.org?.name ?? "",
          });
        } else if (email.eventType === "RECIPIENT_DETAILS_SUBMITTED") {
          tpl = generateDetailsReceivedEmail({
            id: order.id,
            recipientName: order.recipientName,
            recipientToken: rawToken,
            yswsName,
          });
        } else if (email.eventType === "SHIPMENT_CREATED" && order.shipments[0]) {
          const shipment = order.shipments[0];
          tpl = generateShippedEmail({
            id: order.id,
            recipientName: order.recipientName,
            recipientToken: rawToken,
            trackingNumber: shipment.trackingNumber ?? "n/a",
            carrier: shipment.carrier ?? "the courier",
          });
        } else if (email.eventType === "STATUS_CHANGED") {
          tpl = generateDeliveredEmail({
            id: order.id,
            recipientName: order.recipientName,
            recipientToken: rawToken,
          });
        }
      }

      if (!tpl) {
        await updateEmailDeliveryStatus(email.id, "failed", "no template for event");
        failed += 1;
        continue;
      }

      try {
        await getProvider().send({
          to: email.recipientEmail,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
          meta: { orderId: email.orderId ?? undefined },
        });
        await updateEmailDeliveryStatus(email.id, "sent");
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown error";
        await updateEmailDeliveryStatus(email.id, "failed", message);
        failed += 1;
        await auditLog({
          entityType: "EmailDelivery",
          entityId: email.id,
          action: "EMAIL_FAILED",
          actor: "system",
          actorType: "SYSTEM",
          description: `Failed to send email: ${message}`,
          requestId: await getRequestId(),
        });
      }
    } catch (error) {
      await updateEmailDeliveryStatus(
        email.id,
        "failed",
        error instanceof Error ? error.message : "Unknown error"
      );
      failed += 1;
    }
  }

  return { sent, failed };
}
