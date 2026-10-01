import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchTrackedTime, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import {
  lockSubmissionUser,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";
import type { LapseEvidenceItem } from "@/lib/journal-lapse";

export type JournalClaimStatus =
  | "claimed"
  | "nothing-new"
  | "no-project"
  | "unlinked"
  | "unavailable";

export type JournalSaveInput = {
  projectId: string;
  title: string;
  content: string;
  entryDate: Date;
  imageUrls: string[];
  lapseIds: string[];
  lapseEvidence: LapseEvidenceItem[];
};

export type JournalSaveResult = {
  id: string;
  capturedSeconds: number | null;
  claimStatus: JournalClaimStatus;
};

type TotalRead =
  | { kind: "ok"; seconds: number }
  | { kind: "unlinked" }
  | { kind: "unavailable" };

/** Remote read, always performed before any row lock is taken. */
async function readProjectTotal(
  userId: string,
  hackatimeProjects: string[],
): Promise<TotalRead> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return { kind: "unlinked" };
  if (hackatimeProjects.length === 0) return { kind: "unavailable" };
  const tracked = await fetchTrackedTime(linked.accessToken, hackatimeProjects, YSWS_START_DATE);
  if (!tracked) return { kind: "unavailable" };
  const seconds = hackatimeProjects.reduce((sum, name) => sum + (tracked.get(name) ?? 0), 0);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return { kind: "unavailable" };
  }
  return { kind: "ok", seconds };
}

function toJson(value: LapseEvidenceItem[]): Prisma.InputJsonValue | undefined {
  return value.length > 0 ? (value as unknown as Prisma.InputJsonValue) : undefined;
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
      // Same lock order as submissions (user first).
      await lockSubmissionUser(tx, userId);
      const prior = await tx.journalEntry.aggregate({
        where: { userId, projectId: project.id, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      });
      const alreadyClaimed = prior._sum.capturedSeconds ?? 0;

      let capturedSeconds: number | null = null;
      let claimStatus: JournalClaimStatus;
      if (project.hackatimeProjects.length === 0) {
        claimStatus = "no-project";
      } else if (read.kind === "unlinked") {
        claimStatus = "unlinked";
      } else if (read.kind === "unavailable") {
        claimStatus = "unavailable";
      } else {
        // Hackatime totals can shrink; never claim negative.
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
          lapseIds: input.lapseIds,
          lapseEvidence: toJson(input.lapseEvidence),
          capturedSeconds,
        },
      });
      return { id: entry.id, capturedSeconds, claimStatus };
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

