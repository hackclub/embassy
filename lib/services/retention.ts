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

  // One statement is an atomic transaction, including ciphertext AND lookup
  // hash. Lock eligible parents before touching children: an order being reopened
  // cannot slip between a findMany and an unconditional update. Concurrent sweeps
  // skip locked rows rather than competing for the same batch.
  // Include child-only/hash-only/link-only leftovers from incomplete sweeps.
  // createdByUserId can identify the recipient (org/API order entry points),
  // not just an operator, so it belongs to the same terminal-order PII purge.
  const [scrubbed] = await prisma.$queryRaw<{ count: number }[]>`
    WITH eligible AS MATERIALIZED (
      SELECT o."id" FROM "PassportOrder" o
      WHERE o."currentState" IN ('DELIVERED', 'CANCELLED', 'ERROR')
        AND o."updatedAt" < ${shipCutoff}
        AND (
          o."recipientName" IS NOT NULL OR o."recipientEmail" IS NOT NULL
          OR o."recipientToken" IS NOT NULL OR o."recipientTokenHash" IS NOT NULL
          OR o."recipientUserId" IS NOT NULL OR o."createdByUserId" IS NOT NULL
          OR EXISTS (
            SELECT 1 FROM "PassportRecipient" r WHERE r."orderId" = o."id"
              AND (
                r."email" IS DISTINCT FROM ('purged-' || r."id" || '@retention.invalid')
                OR r."name" IS NOT NULL OR r."userId" IS NOT NULL
                OR r."addressLine1" IS NOT NULL OR r."addressLine2" IS NOT NULL
                OR r."city" IS NOT NULL OR r."stateProvince" IS NOT NULL
                OR r."postalCode" IS NOT NULL OR r."country" IS NOT NULL
                OR r."dateOfBirth" IS NOT NULL OR r."emergencyContact" IS NOT NULL
                OR r."photoUrl" IS NOT NULL
              )
          )
          OR EXISTS (
            SELECT 1 FROM "Shipment" s WHERE s."orderId" = o."id"
              AND s."recipientEmail" IS NOT NULL
          )
        )
      ORDER BY o."updatedAt", o."id"
      LIMIT 1000
      FOR UPDATE OF o SKIP LOCKED
    ), orders AS (
      UPDATE "PassportOrder" o SET
        "recipientName" = NULL, "recipientEmail" = NULL,
        "recipientToken" = NULL, "recipientTokenHash" = NULL,
        "recipientUserId" = NULL, "createdByUserId" = NULL
      FROM eligible e WHERE o."id" = e."id"
      RETURNING o."id"
    ), recipients AS (
      UPDATE "PassportRecipient" r SET
        "email" = 'purged-' || r."id" || '@retention.invalid',
        "name" = NULL, "userId" = NULL,
        "addressLine1" = NULL, "addressLine2" = NULL,
        "city" = NULL, "stateProvince" = NULL, "postalCode" = NULL,
        "country" = NULL, "dateOfBirth" = NULL, "emergencyContact" = NULL, "photoUrl" = NULL
      FROM eligible e WHERE r."orderId" = e."id"
      RETURNING r."id"
    ), shipments AS (
      UPDATE "Shipment" s SET "recipientEmail" = NULL
      FROM eligible e WHERE s."orderId" = e."id"
      RETURNING s."id"
    )
    SELECT COUNT(*)::integer AS count FROM orders
  `;
  // Intentionally preserve updatedAt: anonymisation is not order activity, and
  // must not postpone another sweep of legacy/late-arriving child PII.

  const audit = await prisma.auditLog.deleteMany({
    where: { createdAt: { lt: auditCutoff } },
  });
  const email = await prisma.emailDelivery.deleteMany({
    where: { createdAt: { lt: emailCutoff } },
  });

  return {
    auditPurged: audit.count,
    emailPurged: email.count,
    recipientPiiScrubbed: scrubbed?.count ?? 0,
  };
}
