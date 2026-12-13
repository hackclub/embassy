import type { Prisma, Submission } from "@/generated/prisma/client";
import { MAX_PENDING_SUBMISSIONS_PER_USER } from "@/lib/constants";
import { auditLog } from "@/lib/audit";
import type { CreditActor } from "@/lib/services/credits.service";
import { awaitingReviewStatuses } from "@/lib/submission-status";

export const ARI_ACTOR: CreditActor = { id: "ari", actorType: "SYSTEM" };

export class SubmissionAccountingError extends Error {}

export class SubmissionHeldError extends SubmissionAccountingError {}

export async function lockSubmissionUser(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

export type AccountingSource = {
  hackatimeSourceUid: string;
  hackatimeSourceProjects: string[];
  hackatimeSourceStartDate: string;
};

export async function assertSubmissionSourceAvailable(
  tx: Prisma.TransactionClient,
  userId: string,
  source: AccountingSource,
  ignore: { submissionId?: string; reshipOfProjectId?: string | null } = {},
) {
  const names = [
    ...new Set(source.hackatimeSourceProjects.filter(Boolean)),
  ].sort();
  if (names.length === 0) {
    throw new SubmissionAccountingError(
      "Link at least one Hackatime project before submitting.",
    );
  }
  for (const name of names) {
    const key = JSON.stringify([source.hackatimeSourceUid, name]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  }
  const notExcluded = ignore.submissionId
    ? { id: { not: ignore.submissionId } }
    : {};
  // a reship is paid only for hours past the project's approved ships, so those
  // alone may share its source
  const notOwnBaseline = ignore.reshipOfProjectId
    ? {
        AND: [
          {
            OR: [
              { projectId: null },
              { projectId: { not: ignore.reshipOfProjectId } },
              { status: { not: "ACCEPTED" as const } },
              { userId: { not: userId } },
            ],
          },
        ],
      }
    : {};
  const overlap = await tx.submission.findFirst({
    where: {
      ...notExcluded,
      ...notOwnBaseline,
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
  const legacy = await tx.submission.findFirst({
    where: {
      ...notExcluded,
      OR: [{ userId }, { user: { hackatimeUid: source.hackatimeSourceUid } }],
      hackatimeWaived: false,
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
  source: AccountingSource | null,
  options: { reship?: boolean } = {},
) {
  const existing = await tx.submission.findMany({
    where: {
      projectId,
      userId,
      OR: [{ status: { not: "REJECTED" } }, { creditsAwarded: { not: null } }],
    },
    select: { status: true },
  });
  if (existing.some((row) => row.status !== "ACCEPTED")) {
    throw new SubmissionAccountingError("This project is already under review.");
  }
  if (existing.length > 0 && !options.reship) {
    throw new SubmissionAccountingError("This project was already accepted.");
  }
  const pendingCount = await tx.submission.count({
    where: { userId, status: { in: [...awaitingReviewStatuses] } },
  });
  if (pendingCount >= MAX_PENDING_SUBMISSIONS_PER_USER) {
    throw new SubmissionAccountingError(
      `You already have ${pendingCount} submissions awaiting review. Wait for a decision before submitting more.`,
    );
  }
  // null only for hardware shipped without hackatime; the reviewer sets its hours
  if (source) {
    await assertSubmissionSourceAvailable(
      tx,
      userId,
      source,
      options.reship ? { reshipOfProjectId: projectId } : {},
    );
  }
}

export async function assertSubmissionCanBeAwarded(
  tx: Prisma.TransactionClient,
  submission: Submission,
) {
  const maker = await tx.user.findUnique({
    where: { id: submission.userId },
    select: { bannedAt: true },
  });
  if (maker?.bannedAt) {
    throw new SubmissionHeldError(
      "The maker is banned, so nothing can be awarded for this submission.",
    );
  }
  if (submission.projectId) {
    const project = await tx.project.findUnique({
      where: { id: submission.projectId },
      select: { permanentlyRejectedAt: true, flaggedAt: true },
    });
    if (project?.flaggedAt) {
      throw new SubmissionHeldError(
        "The project is flagged, so nothing can be awarded for this submission until the flag is cleared.",
      );
    }
    if (project?.permanentlyRejectedAt) {
      throw new SubmissionAccountingError(
        "This project was permanently rejected, so nothing more can be awarded for it.",
      );
    }
  }
  if (submission.hackatimeWaived) return;
  const {
    hackatimeSourceUid,
    hackatimeSourceProjects,
    hackatimeSourceStartDate,
  } = submission;
  if (
    !hackatimeSourceUid ||
    hackatimeSourceProjects.length === 0 ||
    !hackatimeSourceStartDate
  ) {
    throw new SubmissionAccountingError(
      "This legacy submission needs its original Hackatime source verified before credits can be awarded.",
    );
  }
  await assertSubmissionSourceAvailable(
    tx,
    submission.userId,
    {
      hackatimeSourceUid,
      hackatimeSourceProjects,
      hackatimeSourceStartDate,
    },
    {
      submissionId: submission.id,
      ...(submission.reshipBaselineHours != null
        ? { reshipOfProjectId: submission.projectId }
        : {}),
    },
  );
}

export async function reverseSubmissionCredits(
  tx: Prisma.TransactionClient,
  submission: Submission,
  actor: CreditActor = ARI_ACTOR,
  note?: string,
) {
  if (submission.creditsAwarded === null || submission.creditsAwarded <= 0)
    return;
  await tx.creditTransaction.create({
    data: {
      userId: submission.userId,
      amount: -submission.creditsAwarded,
      type: "ADJUSTED",
      submissionId: submission.id,
      description:
        note ?? `Reversed credits for reverted submission: ${submission.title}`,
    },
  });
  const updated = await tx.user.update({
    where: { id: submission.userId },
    data: { creditsBalance: { decrement: submission.creditsAwarded } },
    select: { creditsBalance: true },
  });
  await auditLog(
    {
      entityType: "Submission",
      entityId: submission.id,
      action: "CREDITS_REVERSED",
      actor: actor.id,
      actorType: actor.actorType,
      beforeValue: { creditsAwarded: submission.creditsAwarded },
      afterValue: {
        amount: -submission.creditsAwarded,
        balanceBefore: updated.creditsBalance + submission.creditsAwarded,
        balanceAfter: updated.creditsBalance,
        userId: submission.userId,
        submissionId: submission.id,
      },
      description: note
        ? `Reversed ${submission.creditsAwarded} credits: ${note}`
        : `Reversed ${submission.creditsAwarded} credits from reverted submission "${submission.title}"`,
    },
    tx,
  );
}

export const minimumShipSeconds = 2 * 3600;

export function shortOfMinimumShipTime(trackedSeconds: number): string | null {
  if (trackedSeconds >= minimumShipSeconds) return null;
  const trackedMinutes = Math.max(0, Math.floor(trackedSeconds / 60));
  const tracked = `${Math.floor(trackedMinutes / 60)}h ${trackedMinutes % 60}m`;
  return `You need at least 2 hours tracked on Hackatime to submit. You have ${tracked} so far.`;
}
