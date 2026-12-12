import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";
import { notFound } from "../../errors";
import { peopleById } from "../shared/people";

export const journalSelect = {
  id: true,
  userId: true,
  title: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  journalHours: true,
  ariApprovedHours: true,
  ariDecision: true,
  creditsAwarded: true,
  unifiedAirtableRecordId: true,
  unifiedError: true,
  projectId: true,
  project: { select: { id: true, title: true, flaggedAt: true } },
  _count: { select: { teammates: true } },
} as const;

type JournalRow = Awaited<
  ReturnType<
    typeof prisma.submission.findMany<{ select: typeof journalSelect }>
  >
>[number];

const hourMs = 3_600_000;

export async function serializeJournals(rows: JournalRow[], pii: boolean) {
  const makers = await peopleById(
    rows.map((row) => row.userId),
    pii,
  );
  return rows.map((row) => ({
    submission_id: row.id,
    title: row.title,
    status: row.status.toLowerCase(),
    created_at: row.createdAt.toISOString(),
    reviewed_at: row.reviewedAt?.toISOString() ?? null,
    journal_hours: row.journalHours,
    approved_hours: row.ariApprovedHours,
    decision: row.ariDecision,
    credits_awarded:
      row.creditsAwarded === null ? null : stampAmount(row.creditsAwarded),
    unified:
      row.unifiedAirtableRecordId || row.unifiedError
        ? { record_id: row.unifiedAirtableRecordId, error: row.unifiedError }
        : null,
    maker: makers.get(row.userId) ?? null,
    project: row.project
      ? {
          id: row.project.id,
          title: row.project.title,
          flagged: row.project.flaggedAt !== null,
        }
      : null,
    teammates: row._count.teammates,
    waiting_hours:
      row.status === "SUBMITTED"
        ? Math.floor((Date.now() - row.createdAt.getTime()) / hourMs)
        : null,
  }));
}

export async function journalDetail(row: JournalRow, pii: boolean) {
  const [summary] = await serializeJournals([row], pii);
  const full = await prisma.submission.findUnique({
    where: { id: row.id },
    select: { journalMarkdown: true, journalUrl: true },
  });
  if (!full) throw notFound("No such journal.");
  const entries = row.projectId
    ? await prisma.journalEntry.findMany({
        where: { projectId: row.projectId, userId: row.userId },
        orderBy: [{ entryDate: "asc" }, { id: "asc" }],
        select: {
          title: true,
          content: true,
          entryDate: true,
          imageUrls: true,
          capturedSeconds: true,
        },
      })
    : [];
  return {
    journal: {
      ...summary,
      markdown: full.journalMarkdown,
      url: full.journalUrl,
      entries: entries.map((entry) => ({
        title: entry.title,
        content: entry.content,
        entry_date: entry.entryDate.toISOString(),
        image_urls: entry.imageUrls,
        captured_seconds: entry.capturedSeconds,
      })),
    },
  };
}
