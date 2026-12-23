import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { entrySeconds } from "@/lib/entry-seconds";
import { isAwaitingReview } from "@/lib/submission-status";

export type JournalEntryLapseView = {
  id: string;
  name: string;
  durationSeconds: number;
};

export type JournalEntryView = {
  id: string;
  title: string;
  content: string;
  entryDate: Date;
  imageUrls: string[];
  unrecordedSeconds: number;
  entrySeconds: number;
  lapses: JournalEntryLapseView[];
  editable: boolean;
  mine: boolean;
};

export type ProjectEditState = {
  underReview: boolean;
  shippedAt: Date | null;
};

const underReviewMessage =
  "This project is under review, so its journal can't be changed right now.";
const shippedMessage =
  "This entry was already part of a submission, so it can't be changed.";

// why an entry can't be written to, or null; hold the maker's submission lock when writing
export async function entryLock(
  db: Prisma.TransactionClient,
  entry: { projectId: string | null; createdAt?: Date },
): Promise<string | null> {
  if (!entry.projectId) return null;
  const state = await projectEditState(entry.projectId, db);
  if (state.underReview) return underReviewMessage;
  return entry.createdAt && state.shippedAt && entry.createdAt <= state.shippedAt
    ? shippedMessage
    : null;
}

export async function projectEditState(
  projectId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<ProjectEditState> {
  const submissions = await db.submission.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    select: { status: true, createdAt: true, creditsAwarded: true },
  });
  const shipped = submissions.find(
    (submission) =>
      submission.status !== "REJECTED" || submission.creditsAwarded !== null,
  );
  return {
    underReview: submissions.some((submission) =>
      isAwaitingReview(submission.status),
    ),
    shippedAt: shipped?.createdAt ?? null,
  };
}

export async function listProjectJournal(
  projectId: string,
  userId: string,
): Promise<JournalEntryView[]> {
  const member = await prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      OR: [{ userId }, { members: { some: { userId } } }],
    },
    select: { id: true },
  });
  if (!member) return [];

  const [rows, state] = await Promise.all([
    prisma.journalEntry.findMany({
      where: { projectId },
      orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        userId: true,
        title: true,
        content: true,
        entryDate: true,
        createdAt: true,
        imageUrls: true,
        unrecordedSeconds: true,
        lapses: {
          orderBy: { createdAt: "asc" },
          select: { lapseTimelapseId: true, name: true, durationSeconds: true },
        },
      },
    }),
    projectEditState(projectId),
  ]);

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    content: row.content,
    entryDate: row.entryDate,
    imageUrls: row.imageUrls,
    unrecordedSeconds: row.unrecordedSeconds,
    entrySeconds: entrySeconds(row),
    lapses: row.lapses.map((clip) => ({
      id: clip.lapseTimelapseId,
      name: clip.name,
      durationSeconds: clip.durationSeconds,
    })),
    mine: row.userId === userId,
    editable:
      row.userId === userId &&
      !state.underReview &&
      !(state.shippedAt && row.createdAt <= state.shippedAt),
  }));
}
