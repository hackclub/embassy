import { prisma } from "@/lib/prisma";
import { OrderTransition } from "@/generated/prisma/enums";

// Data-minimisation sweep (bun scripts/run-retention.ts). Caps how long audit
// rows, email log and delivered-order PII linger; see RETENTION_*_MONTHS.

/**
 * Floor for every retention window. One month is the floor because the cutoff
 * is computed with Date#setMonth, which TRUNCATES its argument: any value under
 * 1 (e.g. RETENTION_AUDIT_MONTHS=0.000001, or a stray "0" after a bad deploy)
 * collapses to the current month, so the cutoff becomes "now" and a single run
 * deletes the entire audit trail and email log — irreversibly, because there is
 * no archive. A typo must not be able to do that, so an out-of-range window is
 * rejected loudly (throw) rather than clamped to the default: a silently
 * clamped value would purge with a window nobody asked for.
 */
export const RETENTION_MIN_MONTHS = 1;

/**
 * Rows per DELETE statement. No single statement can remove an unbounded
 * number of rows: each pass is capped here and the loop only stops on a short
 * batch, so the blast radius of one statement — and the transaction it holds —
 * is bounded even when every row in the table is eligible.
 */
export const RETENTION_PURGE_BATCH = 1000;

/**
 * Terminal order states the PII scrub covers. These literals are also written
 * out inside the scrub CTE below; keep both in step.
 */
const SCRUB_STATES: OrderTransition[] = [
  OrderTransition.DELIVERED,
  OrderTransition.CANCELLED,
  OrderTransition.ERROR,
];

function monthsAgo(months: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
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
  };
}

export interface RetentionResult {
  auditPurged: number;
  emailPurged: number;
  recipientPiiScrubbed: number;
}

/** What a sweep would touch, without touching anything. */
export interface RetentionPlan {
  auditCutoff: Date;
  emailCutoff: Date;
  shipCutoff: Date;
  auditEligible: number;
  emailEligible: number;
  /**
   * Upper bound: terminal orders past the PII cutoff. Deliberately does NOT
   * duplicate the scrub's eligibility predicate, which also covers PII living
   * only in PassportRecipient/Shipment rows. Over-reporting here is safe;
   * a predicate copy that drifts would under-report, which is not.
   */
  scrubEligibleOrders: number;
}

export async function previewRetentionPurge(): Promise<RetentionPlan> {
  const { auditCutoff, emailCutoff, shipCutoff } = retentionWindows();
  const [auditEligible, emailEligible, scrubEligibleOrders] = await Promise.all([
    prisma.auditLog.count({ where: { createdAt: { lt: auditCutoff } } }),
    prisma.emailDelivery.count({ where: { createdAt: { lt: emailCutoff } } }),
    prisma.passportOrder.count({
      where: { currentState: { in: SCRUB_STATES }, updatedAt: { lt: shipCutoff } },
    }),
  ]);
  return { auditCutoff, emailCutoff, shipCutoff, auditEligible, emailEligible, scrubEligibleOrders };
}

/** Delete in RETENTION_PURGE_BATCH-row statements until a batch comes up short. */
async function purgeInBatches(
  label: string,
  deleteBatch: (limit: number) => Promise<{ count: number }>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const batch = await deleteBatch(RETENTION_PURGE_BATCH);
    total += batch.count;
    // A short batch means nothing else matches the cutoff. A full batch may or
    // may not be the last one, so loop once more rather than guess.
    if (batch.count < RETENTION_PURGE_BATCH) return total;
    console.warn(
      `retention: ${label} filled a ${RETENTION_PURGE_BATCH}-row batch; deleting another.`,
    );
  }
}

export async function runRetentionPurge(): Promise<RetentionResult> {
  const { auditCutoff, emailCutoff, shipCutoff } = retentionWindows();

  // One statement is atomic, including ciphertext AND lookup hash. Eligible
  // parents are locked before children so a reopened order cannot slip between a
  // read and an unconditional update; concurrent sweeps skip locked rows. Covers
  // child/hash/link-only leftovers, and createdByUserId, which can identify the
  // recipient and not just an operator.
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
      )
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

  // Both deletes are irreversible and there is no archive, so neither runs as
  // one unbounded statement.
  const auditPurged = await purgeInBatches("auditLog", (limit) =>
    prisma.auditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } }, limit }),
  );
  const emailPurged = await purgeInBatches("emailDelivery", (limit) =>
    prisma.emailDelivery.deleteMany({ where: { createdAt: { lt: emailCutoff } }, limit }),
  );

  return {
    auditPurged,
    emailPurged,
    recipientPiiScrubbed: scrubbed?.count ?? 0,
  };
}