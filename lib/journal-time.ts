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
  | "unknown-projects";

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

type TotalRead =
  | { kind: "ok"; seconds: number; missing: string[] }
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
  return { kind: "ok", seconds, missing: read.missing };
}

export async function saveJournalWithTime(
  userId: string,
  input: JournalSaveInput,
): Promise<JournalSaveResult> {
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, userId },
    select: { id: true, hackatimeProjects: true },
  });
  if (!project) throw new SubmissionAccountingError("Project not found.");

  const read: TotalRead = project.hackatimeProjects.length > 0
    ? await readProjectTotal(userId, project.hackatimeProjects)
    : { kind: "unavailable" };

  return prisma.$transaction(
    async (tx) => {
      await lockSubmissionUser(tx, userId);
      const prior = await tx.journalEntry.aggregate({
        where: { userId, projectId: project.id, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      });
      const alreadyClaimed = prior._sum.capturedSeconds ?? 0;

      let capturedSeconds: number | null = null;
      let claimStatus: JournalClaimStatus;
      let missingProjects: string[] = [];
      if (project.hackatimeProjects.length === 0) {
        claimStatus = "no-project";
      } else if (read.kind === "unlinked") {
        claimStatus = "unlinked";
      } else if (read.kind === "expired") {
        claimStatus = "expired";
      } else if (read.kind === "unavailable") {
        claimStatus = "unavailable";
      } else if (read.missing.length > 0) {
        missingProjects = read.missing;
        claimStatus = "unknown-projects";
      } else {
        const delta = Math.max(0, Math.floor(read.seconds - alreadyClaimed));
        capturedSeconds = delta;
        claimStatus = delta > 0 ? "claimed" : "nothing-new";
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

