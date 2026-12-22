import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { OrderTransition } from "@/generated/prisma/enums";

export const RETENTION_MIN_MONTHS = 1;

export const RETENTION_PURGE_BATCH = 1000;

export const SCRUB_STATES: OrderTransition[] = [
  OrderTransition.DELIVERED,
  OrderTransition.CANCELLED,
  OrderTransition.ERROR,
];

function monthsAgo(months: number): Date {
  const d = new Date();
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() - months);
  // 31 may less three months lands in march, which would purge rows still inside the window
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d;
}

function months(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  if (raw < RETENTION_MIN_MONTHS) {
    throw new Error(
      `${name}=${raw} is below the ${RETENTION_MIN_MONTHS}-month floor. Refusing to purge: ` +
        `a sub-month window truncates to the current month, which would make the cutoff "now" ` +
        `and delete every audit row and email delivery.`,
    );
  }
  return raw;
}

function retentionWindows() {
  return {
    auditCutoff: monthsAgo(months("RETENTION_AUDIT_MONTHS", 12)),
    emailCutoff: monthsAgo(months("RETENTION_EMAIL_MONTHS", 12)),
    shipCutoff: monthsAgo(months("RETENTION_RECIPIENT_PII_MONTHS", 6)),
    pageViewCutoff: monthsAgo(months("RETENTION_ANALYTICS_MONTHS", 13)),
  };
}

export interface RetentionResult {
  auditPurged: number;
  emailPurged: number;
  recipientPiiScrubbed: number;
  pageViewsPurged: number;
}

export interface RetentionPlan {
  auditCutoff: Date;
  emailCutoff: Date;
  shipCutoff: Date;
  pageViewCutoff: Date;
  auditEligible: number;
  emailEligible: number;
  scrubEligibleOrders: number;
  pageViewsEligible: number;
}

export async function previewRetentionPurge(): Promise<RetentionPlan> {
  const { auditCutoff, emailCutoff, shipCutoff, pageViewCutoff } = retentionWindows();
  const [auditEligible, emailEligible, scrubEligibleOrders, pageViewsEligible] = await Promise.all([
    prisma.auditLog.count({ where: { createdAt: { lt: auditCutoff } } }),
    prisma.emailDelivery.count({ where: { createdAt: { lt: emailCutoff } } }),
    prisma.passportOrder.count({
      where: { currentState: { in: SCRUB_STATES }, updatedAt: { lt: shipCutoff } },
    }),
    prisma.pageView.count({ where: { createdAt: { lt: pageViewCutoff } } }),
  ]);
  return {
    auditCutoff,
    emailCutoff,
    shipCutoff,
    pageViewCutoff,
    auditEligible,
    emailEligible,
    scrubEligibleOrders,
    pageViewsEligible,
  };
}

async function purgeInBatches(
  label: string,
  deleteBatch: (limit: number) => Promise<{ count: number }>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = await deleteBatch(RETENTION_PURGE_BATCH);
    total += batch.count;
    if (batch.count < RETENTION_PURGE_BATCH) return total;
    console.warn(
      `retention: ${label} filled a ${RETENTION_PURGE_BATCH}-row batch; deleting another.`,
    );
  }
}

export async function runRetentionPurge(): Promise<RetentionResult> {
  const { auditCutoff, emailCutoff, shipCutoff, pageViewCutoff } = retentionWindows();

  const [scrubbed] = await prisma.$queryRaw<{ count: number }[]>`
    WITH eligible AS MATERIALIZED (
      SELECT o."id" FROM "PassportOrder" o
      WHERE o."currentState" IN (${Prisma.join(SCRUB_STATES)})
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
        LIMIT ${RETENTION_PURGE_BATCH}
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

  const auditPurged = await purgeInBatches("auditLog", (limit) =>
    prisma.auditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } }, limit }),
  );
  const emailPurged = await purgeInBatches("emailDelivery", (limit) =>
    prisma.emailDelivery.deleteMany({ where: { createdAt: { lt: emailCutoff } }, limit }),
  );
  const pageViewsPurged = await purgeInBatches("pageView", (limit) =>
    prisma.pageView.deleteMany({ where: { createdAt: { lt: pageViewCutoff } }, limit }),
  );

  return {
    auditPurged,
    emailPurged,
    recipientPiiScrubbed: scrubbed?.count ?? 0,
    pageViewsPurged,
  };
}