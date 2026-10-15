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
      // Backlog swept in while the link was dead counts as already claimed, so
      // the maker is never asked to re-journal to recover it.
      const alreadyClaimed =
        (prior._sum.capturedSeconds ?? 0) + (pending?.unclaimedSeconds ?? 0);

      let capturedSeconds: number | null = null;
      let claimStatus: JournalClaimStatus;
      let missingProjects: string[] = [];
      if (project.hackatimeProjects.length === 0) {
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

/**
 * A token that no longer authenticates can never come back on its own, so the
 * link is cleared the moment we learn that. The maker then sees the ordinary
 * Link Hackatime prompt on their next visit instead of hours that quietly stay
 * at zero.
 */
async function releaseDeadLink(tx: TxClient, userId: string): Promise<void> {
  try {
    await tx.user.updateMany({
      where: { id: userId, hackatimeUid: { not: null } },
      data: { hackatimeUid: null, hackatimeTokenEncrypted: null },
    });
  } catch {
    // Losing the pointer is a courtesy; never fail a journal over it.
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

/**
 * Time a maker earned while their link was dead used to be unrecoverable:
 * claiming only ever happened as a side effect of writing an entry, so the
 * backlog sat invisible until they happened to write another one. This moves
 * it into the project's unclaimed bucket instead, where the next journal
 * picks it up automatically.
 *
 * The transactional variant below is the one the submit path must use: the
 * standalone one reads and writes outside any lock, so a journal landing
 * between its read and the submit transaction's read double-counts or drops
 * seconds, and a failed Hackatime read silently records low hours.
 */
export async function sweepUnclaimedSeconds(
  userId: string,
  projectId: string,
): Promise<number> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId },
    select: { hackatimeProjects: true },
  });
  if (!project || project.hackatimeProjects.length === 0) return 0;

  const read = await readProjectTotal(userId, project.hackatimeProjects);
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

/**
 * Sweep inside the caller's transaction, using a Hackatime total the caller
 * already verified. The project row must already be locked FOR UPDATE by the
 * caller (the submit path does this before revalidating the source), which
 * serialises concurrent journals: they block on the row lock instead of
 * interleaving a read between this sweep and the ledger sum below.
 *
 * Throws SubmissionAccountingError when the total is not verifiable, so the
 * submit path refuses loudly instead of recording low hours silently.
 */
export async function sweepUnclaimedSecondsInTx(
  tx: TxClient,
  userId: string,
  projectId: string,
  trackedSeconds: number,
): Promise<number> {
  if (!Number.isFinite(trackedSeconds) || trackedSeconds < 0) {
    throw new SubmissionAccountingError(
      "Couldn't verify your Hackatime hours right now. Try again in a moment — nothing was submitted.",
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

export const UNJOURNALED_WARN_SECONDS = 900;

export function unjournaledSeconds(trackedSeconds: number, claimedSeconds: number): number {
  return Math.max(0, Math.floor(trackedSeconds - claimedSeconds));
}

