import type { Prisma } from "@/generated/prisma/client";

export const openStatuses = ["SUBMITTED", "FRAUD_REVIEW"] as const;
export const decidedStatuses = ["ACCEPTED", "REJECTED"] as const;
export const decidedLimit = 200;
export const decidedWindowMs = 14 * 24 * 60 * 60 * 1000;

// no title, owner or link: the reconciler only needs ids, states and the applied sequence
export const reconcileSelect = {
  id: true,
  status: true,
  ariSubmissionId: true,
  ariPhase: true,
  ariDecision: true,
  reviewSequence: true,
  updatedAt: true,
} satisfies Prisma.SubmissionSelect;

type ReconcileRow = Prisma.SubmissionGetPayload<{
  select: typeof reconcileSelect;
}>;

export function serializeReconcileRow(row: ReconcileRow) {
  return {
    ship_id: row.ariSubmissionId,
    external_id: row.id,
    status: row.status.toLowerCase(),
    phase: row.ariPhase,
    decision: row.ariDecision,
    applied_sequence: row.reviewSequence,
    updated_at: row.updatedAt.toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}
