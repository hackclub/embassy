import type { Prisma } from '../../generated/prisma/client';

// flags and fraud review must never change what the page shows, so neither is filtered on
export const shippedStatuses = ['SUBMITTED', 'FRAUD_REVIEW', 'ACCEPTED'] as const;

export function shippedProjectWhere(userId: string): Prisma.ProjectWhereInput {
  return {
    userId,
    deletedAt: null,
    permanentlyRejectedAt: null,
    submissions: { some: { status: { in: [...shippedStatuses] } } }
  };
}
