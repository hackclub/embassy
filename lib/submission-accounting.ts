import type { Prisma, Submission } from "@/generated/prisma/client";
import { MAX_PENDING_SUBMISSIONS_PER_USER } from "@/lib/constants";

export class SubmissionAccountingError extends Error {}

/** Lock User before any source lock. */
export async function lockSubmissionUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

export type AccountingSource = {
  hackatimeSourceUid: string;
  hackatimeSourceProjects: string[];
  hackatimeSourceStartDate: string;
};

/** Start date excluded from the lock: cumulative periods overlap. */
export async function assertSubmissionSourceAvailable(
  tx: Prisma.TransactionClient,
  userId: string,
  source: AccountingSource,
  excludeSubmissionId?: string,
) {
  const names = [...new Set(source.hackatimeSourceProjects.filter(Boolean))].sort();
  if (names.length === 0) {
    throw new SubmissionAccountingError("Link at least one Hackatime project before submitting.");
  }
  for (const name of names) {
    const key = JSON.stringify([source.hackatimeSourceUid, name]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  }
  const notExcluded = excludeSubmissionId ? { id: { not: excludeSubmissionId } } : {};
  // Overlap test runs in SQL (GIN-indexed): any shared project under the same
  // Hackatime uid on a live or awarded submission blocks.
  const overlap = await tx.submission.findFirst({
    where: {
      ...notExcluded,
      hackatimeSourceUid: source.hackatimeSourceUid,
      hackatimeSourceProjects: { hasSome: names },
      OR: [
        { status: { in: ["SUBMITTED", "ACCEPTED"] } },
        { creditsAwarded: { not: null } },
      ],
    },
    select: { id: true },
  });
  if (overlap) throw new SubmissionAccountingError(SOURCE_TAKEN);
  // Never trust mutable Project links to reconstruct legacy identity.
  const legacy = await tx.submission.findFirst({
    where: {
      ...notExcluded,
      OR: [{ userId }, { user: { hackatimeUid: source.hackatimeSourceUid } }],
      AND: [
        {
          OR: [
            { hackatimeSourceUid: null },
            { hackatimeSourceStartDate: null },
            { hackatimeSourceProjects: { isEmpty: true } },
          ],
        },
        {
          OR: [
            { status: { in: ["SUBMITTED", "ACCEPTED"] } },
            { creditsAwarded: { not: null } },
          ],
        },
      ],
    },
    select: { id: true },
  });
  if (legacy) throw new SubmissionAccountingError(SOURCE_TAKEN);
}

const SOURCE_TAKEN =
  "This Hackatime time is already reserved or earlier submissions need their source verified. Ask an admin for help.";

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
  const { hackatimeSourceUid, hackatimeSourceProjects, hackatimeSourceStartDate } = submission;
  if (!hackatimeSourceUid || hackatimeSourceProjects.length === 0 || !hackatimeSourceStartDate) {
    throw new SubmissionAccountingError("This legacy submission needs its original Hackatime source verified before credits can be awarded.");
  }
  await assertSubmissionSourceAvailable(tx, submission.userId, {
    hackatimeSourceUid, hackatimeSourceProjects, hackatimeSourceStartDate,
  }, submission.id);
}

/** Debt is intentional: never clamp on reversal. */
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
