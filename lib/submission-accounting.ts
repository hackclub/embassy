import type { Prisma, Submission } from "@/generated/prisma/client";
import { MAX_PENDING_SUBMISSIONS_PER_USER } from "@/lib/constants";

export class SubmissionAccountingError extends Error {}

/** Lock order for every submission mutation: User, then accounting source.
 * Use READ COMMITTED so reads after waiting on a lock see the last commit.
 */
export async function lockSubmissionUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

export type AccountingSource = {
  hackatimeSourceUid: string;
  hackatimeSourceProject: string;
  hackatimeSourceStartDate: string;
};

/** Source locks also serialize reuse after a Hackatime account changes owners.
 * Ignore the start date in the lock/check: cumulative periods can overlap.
 */
export async function assertSubmissionSourceAvailable(
  tx: Prisma.TransactionClient,
  userId: string,
  source: AccountingSource,
  excludeSubmissionId?: string,
) {
  const key = JSON.stringify([source.hackatimeSourceUid, source.hackatimeSourceProject]);
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  const conflict = await tx.submission.findFirst({
    where: {
      ...(excludeSubmissionId ? { id: { not: excludeSubmissionId } } : {}),
      // Include inconsistent legacy rows that still carry an award as well.
      AND: [
        { OR: [{ status: { in: ["SUBMITTED", "ACCEPTED"] } }, { creditsAwarded: { not: null } }] },
        { OR: [
          { hackatimeSourceUid: source.hackatimeSourceUid, hackatimeSourceProject: source.hackatimeSourceProject },
          // Never trust mutable Project links to reconstruct legacy identity.
          { AND: [
            { OR: [{ userId }, { user: { hackatimeUid: source.hackatimeSourceUid } }] },
            { OR: [{ hackatimeSourceUid: null }, { hackatimeSourceProject: null }, { hackatimeSourceStartDate: null }] },
          ] },
        ] },
      ],
    },
    select: { id: true },
  });
  if (conflict) {
    throw new SubmissionAccountingError("This Hackatime time is already reserved or earlier submissions need their source verified. Ask an admin for help.");
  }
}

export async function assertSubmissionCanBeCreated(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
  source: AccountingSource,
) {
  const existing = await tx.submission.findFirst({
    where: { projectId, OR: [{ status: { not: "REJECTED" } }, { creditsAwarded: { not: null } }] },
    select: { status: true },
  });
  if (existing) throw new SubmissionAccountingError(existing.status === "ACCEPTED"
    ? "This project was already accepted." : "This project is already under review.");
  const pendingCount = await tx.submission.count({ where: { userId, status: "SUBMITTED" } });
  if (pendingCount >= MAX_PENDING_SUBMISSIONS_PER_USER) {
    throw new SubmissionAccountingError(`You already have ${pendingCount} submissions awaiting review. Wait for a decision before submitting more.`);
  }
  await assertSubmissionSourceAvailable(tx, userId, source);
}

/** Must be called inside a user-locked transaction, before awarding credits. */
export async function assertSubmissionCanBeAwarded(tx: Prisma.TransactionClient, submission: Submission) {
  const { hackatimeSourceUid, hackatimeSourceProject, hackatimeSourceStartDate } = submission;
  if (!hackatimeSourceUid || !hackatimeSourceProject || !hackatimeSourceStartDate) {
    throw new SubmissionAccountingError("This legacy submission needs its original Hackatime source verified before credits can be awarded.");
  }
  await assertSubmissionSourceAvailable(tx, submission.userId, {
    hackatimeSourceUid, hackatimeSourceProject, hackatimeSourceStartDate,
  }, submission.id);
}

/** Read the reversal amount only from the locked, current submission row.
 * Debt is intentional if credits were spent: clamping would erase liability.
 */
export async function reverseSubmissionCredits(tx: Prisma.TransactionClient, submission: Submission) {
  if (submission.creditsAwarded === null || submission.creditsAwarded <= 0) return;
  await tx.creditTransaction.create({ data: {
    userId: submission.userId,
    amount: -submission.creditsAwarded,
    type: "ADJUSTED",
    submissionId: submission.id,
    description: `Reversed credits for reverted submission: ${submission.title}`,
  } });
  await tx.user.update({
    where: { id: submission.userId },
    data: { creditsBalance: { decrement: submission.creditsAwarded } },
  });
}
