import { prisma } from "../prisma";
import { sendEmail } from "../email/send";
import { captureEmailError } from "../sentry";
import { revealRecipientToken } from "../recipient-token";
import type { EventType } from "../../generated/prisma/enums";
import { createEmailDelivery, emailFeatureEnabled } from "./emailQueue";
import {
  generateDeliveredEmail,
  generateDetailsReceivedEmail,
  generateOrderCreatedEmail,
  generateShippedEmail,
} from "./emailTexts";

export { processEmailQueue } from "./emailQueue";

export type OrderEmailKind = "created" | "details" | "shipped" | "delivered";

export type OrderEmailOutcome = "sent" | "queued" | "failed" | "skipped";

export async function deliverOrderEmail(
  orderId: string,
  kind: OrderEmailKind,
  { resend = false }: { resend?: boolean } = {}
): Promise<OrderEmailOutcome> {
  try {
    const order = await prisma.passportOrder.findUnique({
      where: { id: orderId },
      include: {
        ysws: { select: { name: true } },
        org: { select: { name: true } },
        shipments: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    const shipment = order?.shipments[0];
    const rawToken = await revealRecipientToken(order?.recipientToken);
    if (!order || !order.recipientEmail || !rawToken) return "skipped";
    const eventType: EventType =
      kind === "created"
        ? "ORDER_CREATED"
        : kind === "details"
          ? "RECIPIENT_DETAILS_SUBMITTED"
          : kind === "shipped"
            ? "SHIPMENT_CREATED"
            : "STATUS_CHANGED";

    if (kind === "shipped" || kind === "delivered") {
      const already = await prisma.emailDelivery.findFirst({
        where: { orderId: order.id, eventType },
        select: { id: true },
      });
      if (already) return "skipped";
    }

    if (!emailFeatureEnabled()) {
      if (resend) {
        const requeued = await prisma.emailDelivery.updateMany({
          where: { orderId: order.id, eventType },
          data: {
            recipientEmail: order.recipientEmail,
            status: "pending",
            attempts: 0,
            sentAt: null,
            lastAttemptAt: null,
            errorMessage: null,
          },
        });
        if (requeued.count > 0) return "queued";
      }
      await createEmailDelivery({
        orderId: order.id,
        recipientEmail: order.recipientEmail,
        eventType,
        status: "pending",
      });
      return "queued";
    }

    const yswsName = order.ysws?.name ?? order.org?.name ?? "Hack Club";
    const tpl =
      kind === "created"
        ? generateOrderCreatedEmail({
            id: order.id,
            recipientName: order.recipientName,
            recipientToken: rawToken,
            yswsName,
            orgName: order.org?.name ?? "",
          })
        : kind === "details"
          ? generateDetailsReceivedEmail({
              id: order.id,
              recipientName: order.recipientName,
              recipientToken: rawToken,
              yswsName,
            })
          : kind === "shipped" && shipment
            ? generateShippedEmail({
                id: order.id,
                recipientName: order.recipientName,
                recipientToken: rawToken,
                trackingNumber: shipment.trackingNumber ?? "n/a",
                carrier: shipment.carrier ?? "the courier",
              })
            : kind === "delivered"
              ? generateDeliveredEmail({
                  id: order.id,
                  recipientName: order.recipientName,
                  recipientToken: rawToken,
                })
              : null;

    if (!tpl) return "skipped";

    const result = await sendEmail({
      orderId: order.id,
      recipientEmail: order.recipientEmail,
      eventType,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      resend,
    });
    return result.ok ? "sent" : "failed";
  } catch (e) {
    captureEmailError(e instanceof Error ? e : new Error(String(e)), {
      orderId,
      emailType: kind,
    });
    return "failed";
  }
}
