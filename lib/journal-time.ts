import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchTrackedTime, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import {
  lockSubmissionUser,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";
import type { LapseEvidenceItem } from "@/lib/journal-lapse";

/**
 * Journaled hours are the only hours that count.
 *
 * A journal entry claims the *delta* between the maker's current Hackatime
 * total for the project and the seconds already claimed by earlier entries on
 * that same project. Time that is never journaled is never claimed — there is
 * no separate "leftover" pool, because the total is re-read from Hackatime on
 * every save and the claims are subtracted from it.
 *
 * This is why no extra sync cursor column is needed: the claim set *is* the
 * cursor. `capturedSeconds === null` means no measurement was possible (legacy
 * entry, unlinked Hackatime, or a failed read) — never infer a duration from
 * it, and never let it subtract from a later claim.
 */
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
  hackatimeProject: string,
): Promise<TotalRead> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return { kind: "unlinked" };
  const tracked = await fetchTrackedTime(linked.accessToken, [hackatimeProject], YSWS_START_DATE);
  const seconds = tracked?.get(hackatimeProject);
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return { kind: "unavailable" };
  }
  return { kind: "ok", seconds };
}

function toJson(value: LapseEvidenceItem[]): Prisma.InputJsonValue | undefined {
  return value.length > 0 ? (value as unknown as Prisma.InputJsonValue) : undefined;
}

/**
 * Persist a journal entry and claim whatever tracked time it newly covers.
 * The entry is always saved: a Hackatime outage downgrades the claim to "no
 * claim" rather than losing the maker's writing, and the hours stay claimable
 * by the next entry.
 */
export async function saveJournalWithTime(
  userId: string,
  input: JournalSaveInput,
): Promise<JournalSaveResult> {
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, userId },
    select: { id: true, hackatimeProject: true },
  });
  if (!project) throw new SubmissionAccountingError("Project not found.");

  // No network I/O while holding locks; the total is a read of remote state.
  const read: TotalRead = project.hackatimeProject
    ? await readProjectTotal(userId, project.hackatimeProject)
    : { kind: "unavailable" };

  return prisma.$transaction(
    async (tx) => {
      // Same lock order as submissions (user first), so a journal save and a
      // submission can never interleave on the same maker's claimed hours.
      await lockSubmissionUser(tx, userId);
      const prior = await tx.journalEntry.aggregate({
        where: { userId, projectId: project.id, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      });
      const alreadyClaimed = prior._sum.capturedSeconds ?? 0;

      let capturedSeconds: number | null = null;
      let claimStatus: JournalClaimStatus;
      if (project.hackatimeProject === null) {
        claimStatus = "no-project";
      } else if (read.kind === "unlinked") {
        claimStatus = "unlinked";
      } else if (read.kind === "unavailable") {
        claimStatus = "unavailable";
      } else {
        // Never negative: Hackatime time can shrink (rewrites, deletions), and
        // a shrink must not create a negative claim.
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

/** Seconds already claimed by this maker's entries on one project. */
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

