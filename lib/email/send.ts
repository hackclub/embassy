import { prisma } from "@/lib/prisma";
import type { EventType } from "@/generated/prisma/client";
import logger from "@/lib/logger";

export interface EmailSendOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  meta?: Record<string, unknown>;
}

export interface EmailProvider {
  readonly name: string;
  send(opts: EmailSendOptions): Promise<{ id: string }>;
}

export function getProvider(): EmailProvider {
  const provider = process.env.EMAIL_PROVIDER ?? "mailpit";
  switch (provider) {
    case "mailpit":
      return { name: "mailpit", send: mailpitSend };
    case "loops":
      return { name: "loops", send: loopsSend };
    default:
      throw new Error(`Unknown EMAIL_PROVIDER: ${provider}`);
  }
}

async function mailpitSend(opts: EmailSendOptions): Promise<{ id: string }> {
  const { sendMailpit } = await import("./providers/mailpit");
  return sendMailpit(opts);
}

async function loopsSend(opts: EmailSendOptions): Promise<{ id: string }> {
  const { sendLoops } = await import("./providers/loops");
  return sendLoops(opts);
}

export async function sendEmail(opts: {
  orderId?: string;
  recipientEmail: string;
  eventType: EventType;
  subject: string;
  html: string;
  text: string;
  resend?: boolean;
}): Promise<{ ok: boolean; deliveryId?: string; error?: string }> {
  // there is one row per order and event, so a resend rewrites it
  const record = (result: {
    status: "sent" | "failed";
    sentAt?: Date;
    lastAttemptAt?: Date;
    errorMessage?: string;
  }) => {
    const data = {
      orderId: opts.orderId,
      recipientEmail: opts.recipientEmail,
      eventType: opts.eventType,
      attempts: 1,
      ...result,
    };
    if (!opts.resend || !opts.orderId) return prisma.emailDelivery.create({ data });
    return prisma.emailDelivery.upsert({
      where: { orderId_eventType: { orderId: opts.orderId, eventType: opts.eventType } },
      create: data,
      update: { sentAt: null, errorMessage: null, ...data },
    });
  };
  if (opts.orderId && !opts.resend) {
    const existing = await prisma.emailDelivery.findFirst({
      where: { orderId: opts.orderId, eventType: opts.eventType },
      select: { id: true },
    });
    if (existing) {
      logger.warn(
        { orderId: opts.orderId, eventType: opts.eventType },
        "email_duplicate_suppressed",
      );
      return { ok: true, deliveryId: existing.id };
    }
  }
  try {
    await getProvider().send({
      to: opts.recipientEmail,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      meta: { orderId: opts.orderId },
    });
    const delivery = await record({ status: "sent", sentAt: new Date() });
    return { ok: true, deliveryId: delivery.id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    logger.error({ err: message, eventType: opts.eventType }, "email_send_failed");
    try {
      await record({
        status: "failed",
        lastAttemptAt: new Date(),
        errorMessage: message.slice(0, 500),
      });
    } catch {
    }
    return { ok: false, error: message };
  }
}
