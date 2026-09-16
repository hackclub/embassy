import { prisma } from "@/lib/prisma";

// Data-minimisation sweep (bun scripts/run-retention.ts, run on a schedule).
// Caps how long audit rows, email log and delivered-order PII linger.
// Thresholds overridable via RETENTION_*_MONTHS env.

function monthsAgo(months: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d;
}

function months(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export interface RetentionResult {
  auditPurged: number;
  emailPurged: number;
  recipientPiiScrubbed: number;
}

export async function runRetentionPurge(): Promise<RetentionResult> {
  const auditCutoff = monthsAgo(months("RETENTION_AUDIT_MONTHS", 12));
  const emailCutoff = monthsAgo(months("RETENTION_EMAIL_MONTHS", 12));
  const shipCutoff = monthsAgo(months("RETENTION_RECIPIENT_PII_MONTHS", 6));

  const DONE_STATES = ["DELIVERED", "CANCELLED", "ERROR"] as const;

  // closed shipments don't need the delivery PII — scrub it, keep the row
  const closedOrders = await prisma.passportOrder.findMany({
    where: {
      currentState: { in: [...DONE_STATES] },
      updatedAt: { lt: shipCutoff },
      OR: [
        { recipientName: { not: null } },
        { recipientEmail: { not: null } },
        { recipientToken: { not: null } },
      ],
    },
    select: { id: true },
    take: 1000,
  });
  const orderIds = closedOrders.map((o) => o.id);

  if (orderIds.length > 0) {
    await prisma.$transaction([
      prisma.passportOrder.updateMany({
        where: { id: { in: orderIds } },
        data: { recipientName: null, recipientEmail: null, recipientToken: null },
      }),
      prisma.passportRecipient.updateMany({
        where: { orderId: { in: orderIds } },
        data: {
          name: null,
          addressLine1: null,
          addressLine2: null,
          city: null,
          stateProvince: null,
          postalCode: null,
          country: null,
          dateOfBirth: null,
          emergencyContact: null,
          photoUrl: null,
        },
      }),
    ]);
    // magic-link hash column isn't on the generated client — clear via raw SQL
    for (const id of orderIds) {
      await prisma.$executeRawUnsafe(
        `UPDATE "PassportOrder" SET "recipientTokenHash" = NULL WHERE "id" = $1`,
        id,
      );
    }
  }

  const audit = await prisma.auditLog.deleteMany({
    where: { createdAt: { lt: auditCutoff } },
  });
  const email = await prisma.emailDelivery.deleteMany({
    where: { createdAt: { lt: emailCutoff } },
  });

  return {
    auditPurged: audit.count,
    emailPurged: email.count,
    recipientPiiScrubbed: orderIds.length,
  };
}
