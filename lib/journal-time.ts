import { prisma } from "@/lib/prisma";
import { readTrackedTime, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import {
  lockSubmissionUser,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";

export type JournalClaimStatus =
  | "claimed"
  | "nothing-new"
  | "no-project"
  | "unlinked"
  | "unavailable"
  | "expired"
  | "unknown-projects"
  | "archived-projects";

export type JournalSaveInput = {
  projectId: string;
  title: string;
  content: string;
  entryDate: Date;
  imageUrls: string[];
};

export type JournalSaveResult = {
  id: string;
  capturedSeconds: number | null;
  claimStatus: JournalClaimStatus;
  missingProjects: string[];
};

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

export async function saveJournalWithTime(
  userId: string,
  input: JournalSaveInput,
): Promise<JournalSaveResult> {
  const project = await prisma.project.findFirst({
    where: {
      id: input.projectId,
      OR: [{ userId }, { members: { some: { userId } } }],
    },
    select: {
      id: true,
      userId: true,
      hackatimeProjects: true,
      hackatimeClaims: { where: { userId }, select: { name: true } },
    },
  });
  if (!project) throw new SubmissionAccountingError("Project not found.");

  // each member's hours come from their own linked projects, so a collaborator's
  // time is theirs alone; only the owner falls back to the legacy project array
  const ownClaims = project.hackatimeClaims?.map((c) => c.name) ?? [];
  const hackatimeProjects =
    ownClaims.length > 0
      ? ownClaims
      : project.userId === userId
        ? project.hackatimeProjects
        : [];

  const read: TotalRead = hackatimeProjects.length > 0
    ? await readProjectTotal(userId, hackatimeProjects)
    : { kind: "unavailable" };

  return prisma.$transaction(
    async (tx) => {
      await lockSubmissionUser(tx, userId);
      const [prior, pending] = await Promise.all([
        tx.journalEntry.aggregate({
          where: { userId, projectId: project.id, capturedSeconds: { not: null } },
          _sum: { capturedSeconds: true },
        }),
        tx.project.findUnique({
          where: { id: project.id },
          select: { unclaimedSeconds: true },
        }),
      ]);
      const alreadyClaimed =
        (prior._sum.capturedSeconds ?? 0) + (pending?.unclaimedSeconds ?? 0);

      let capturedSeconds: number | null = null;
      let claimStatus: JournalClaimStatus;
      let missingProjects: string[] = [];
      if (hackatimeProjects.length === 0) {
        claimStatus = "no-project";
      } else if (read.kind === "unlinked") {
        claimStatus = "unlinked";
      } else if (read.kind === "expired") {
        claimStatus = "expired";
        await releaseDeadLink(tx, userId);
      } else if (read.kind === "unavailable") {
        claimStatus = "unavailable";
      } else if (read.archived.length > 0) {
        missingProjects = read.archived;
        claimStatus = "archived-projects";
      } else if (read.missing.length > 0) {
        missingProjects = read.missing;
        claimStatus = "unknown-projects";
      } else {
        const delta = Math.max(0, Math.floor(read.seconds - alreadyClaimed));
        capturedSeconds = delta;
        claimStatus = delta > 0 ? "claimed" : "nothing-new";
      }

      if (capturedSeconds !== null && (pending?.unclaimedSeconds ?? 0) > 0) {
        const carried = pending!.unclaimedSeconds;
        capturedSeconds += carried;
        await tx.project.update({
          where: { id: project.id },
          data: { unclaimedSeconds: 0 },
        });
        claimStatus = "claimed";
      }

      const entry = await tx.journalEntry.create({
        data: {
          userId,
          projectId: project.id,
          title: input.title,
          content: input.content,
          entryDate: input.entryDate,
          imageUrls: input.imageUrls,
          capturedSeconds,
        },
      });
      return {
        id: entry.id,
        capturedSeconds,
        claimStatus,
        missingProjects,
      };
    },
    { isolationLevel: "ReadCommitted" },
  );
}

async function releaseDeadLink(tx: TxClient, userId: string): Promise<void> {
  try {
    await tx.user.updateMany({
      where: { id: userId, hackatimeUid: { not: null } },
      data: { hackatimeUid: null, hackatimeTokenEncrypted: null },
    });
  } catch {
  }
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

