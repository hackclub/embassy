import { prisma } from "@/lib/prisma";
import { readTrackedTime, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import { SubmissionAccountingError } from "@/lib/submission-accounting";

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

type TotalRead =
  | { kind: "ok"; seconds: number; missing: string[]; archived: string[] }
  | { kind: "expired" }
  | { kind: "unlinked" }
  | { kind: "unavailable" };

async function readProjectTotal(
  userId: string,
  hackatimeProjects: string[],
): Promise<TotalRead> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return { kind: "unlinked" };
  if (hackatimeProjects.length === 0) return { kind: "unavailable" };
  const read = await readTrackedTime(
    linked.accessToken,
    hackatimeProjects,
    YSWS_START_DATE,
  );
  if (read.kind === "expired") return { kind: "expired" };
  if (read.kind === "unavailable") return { kind: "unavailable" };
  const seconds = [...read.seconds.values()].reduce((sum, n) => sum + n, 0);
  if (!Number.isFinite(seconds) || seconds < 0) return { kind: "unavailable" };
  return { kind: "ok", seconds, missing: read.missing, archived: read.archived };
}

export async function claimedSecondsForProject(
  userId: string,
  projectId: string,
): Promise<number> {
  const prior = await prisma.journalEntry.aggregate({
    where: { userId, projectId, capturedSeconds: { not: null } },
    _sum: { capturedSeconds: true },
  });
  return prior._sum.capturedSeconds ?? 0;
}

export async function sweepUnclaimedSeconds(
  userId: string,
  projectId: string,
): Promise<number> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId },
    select: {
      userId: true,
      hackatimeProjects: true,
      hackatimeClaims: { where: { userId }, select: { name: true } },
    },
  });
  const ownClaims = project?.hackatimeClaims?.map((c) => c.name) ?? [];
  const projects =
    project == null
      ? []
      : ownClaims.length > 0
        ? ownClaims
        : project.userId === userId
          ? project.hackatimeProjects
          : [];
  if (projects.length === 0) return 0;

  const read = await readProjectTotal(userId, projects);
  if (read.kind !== "ok" || read.missing.length > 0) return 0;

  const alreadyClaimed = await claimedSecondsForProject(userId, projectId);
  const pending = await prisma.project.findUnique({
    where: { id: projectId },
    select: { unclaimedSeconds: true },
  });
  const backlog = Math.max(
    0,
    Math.floor(read.seconds - alreadyClaimed - (pending?.unclaimedSeconds ?? 0)),
  );
  if (backlog <= 0) return 0;

  await prisma.project.update({
    where: { id: projectId },
    data: { unclaimedSeconds: { increment: backlog } },
  });
  return backlog;
}

export async function sweepUnclaimedSecondsInTx(
  tx: TxClient,
  userId: string,
  projectId: string,
  trackedSeconds: number,
): Promise<number> {
  if (!Number.isFinite(trackedSeconds) || trackedSeconds < 0) {
    throw new SubmissionAccountingError(
      "Couldn't verify your Hackatime hours right now. Try again in a moment. Nothing was submitted.",
    );
  }
  const alreadyClaimed =
    (
      await tx.journalEntry.aggregate({
        where: { userId, projectId, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      })
    )._sum.capturedSeconds ?? 0;
  const pending = await tx.project.findUnique({
    where: { id: projectId },
    select: { unclaimedSeconds: true },
  });
  const backlog = Math.max(
    0,
    Math.floor(trackedSeconds - alreadyClaimed - (pending?.unclaimedSeconds ?? 0)),
  );
  if (backlog <= 0) return 0;
  await tx.project.update({
    where: { id: projectId },
    data: { unclaimedSeconds: { increment: backlog } },
  });
  return backlog;
}

