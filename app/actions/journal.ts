"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { httpUrlSchema } from "@/lib/http-url";
import { attachLapsesToEntry } from "@/lib/journal-lapse";
import { entryLock } from "@/lib/journal-entries";
import { lockSubmissionUser } from "@/lib/submission-accounting";
import { lapseMaxClipsPerEntry } from "@/lib/lapse";
import { projectTrackIsHardware } from "@/lib/project-track";
import {
  signedOutDeleteMessage,
  signedOutSaveMessage,
} from "@/lib/journalSignedOut";

const maxImages = 8;
const maxUnrecordedSeconds = 24 * 60 * 60;

export type JournalActionResult = {
  ok?: string;
  error?: string;
  entryId?: string;
};

const entryFields = {
  title: z.string().trim().min(1, "Give the entry a title.").max(120),
  content: z
    .string()
    .trim()
    .min(1, "Write something about what you did.")
    .max(20_000),
  entryDate: z.coerce.date(),
  imageUrls: z.array(httpUrlSchema).max(maxImages).default([]),
  unrecordedSeconds: z
    .number()
    .int()
    .min(0)
    .max(maxUnrecordedSeconds)
    .default(0),
  timelapseIds: z
    .array(z.string().trim().min(1).max(100))
    .max(lapseMaxClipsPerEntry)
    .default([]),
};

const createSchema = z.object({ projectId: z.string().min(1), ...entryFields });
const updateSchema = z.object({ entryId: z.string().min(1), ...entryFields });

export type JournalEntryInput = z.input<typeof createSchema>;
export type JournalEntryUpdateInput = z.input<typeof updateSchema>;

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the entry and try again.";
}

function refresh() {
  revalidatePath("/me/projects");
  revalidatePath("/me");
}

export async function createJournalEntry(
  input: JournalEntryInput,
): Promise<JournalActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: signedOutSaveMessage };

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { projectId, timelapseIds, unrecordedSeconds, ...fields } = parsed.data;

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: { id: true, track: true },
  });
  if (!project) return { error: "Project not found." };
  if (!projectTrackIsHardware(project.track))
    return { error: "Journal entries are only for hardware projects." };

  const written = await prisma.$transaction(async (tx) => {
    await lockSubmissionUser(tx, user.id);
    const locked = await entryLock(tx, { projectId: project.id });
    if (locked) return { error: locked };
    return tx.journalEntry.create({
      // dated under the lock, so it can't land before a ship that didn't count it
      data: { ...fields, userId: user.id, projectId: project.id, createdAt: new Date() },
      select: { id: true },
    });
  });
  if ("error" in written) return { error: written.error };
  const entry = written;
  const attached = await attachLapsesToEntry({
    userId: user.id,
    entryId: entry.id,
    timelapseIds,
    unrecordedSeconds,
  });
  if (!attached.ok) {
    await prisma.journalEntry.deleteMany({
      where: { id: entry.id, userId: user.id },
    });
    return { error: attached.error };
  }

  refresh();
  return { ok: "Entry added.", entryId: entry.id };
}

async function loadOwnEntry(entryId: string, userId: string) {
  const entry = await prisma.journalEntry.findFirst({
    where: {
      id: entryId,
      userId,
      project: {
        deletedAt: null,
        OR: [{ userId }, { members: { some: { userId } } }],
      },
    },
    select: { id: true, projectId: true, createdAt: true },
  });
  if (!entry?.projectId) return { error: "Entry not found." } as const;
  const locked = await entryLock(prisma, entry);
  if (locked) return { error: locked } as const;
  return { entry } as const;
}

async function writeUnlessShipped(
  userId: string,
  entry: { projectId: string | null; createdAt: Date },
  write: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    await lockSubmissionUser(tx, userId);
    const locked = await entryLock(tx, entry);
    if (!locked) await write(tx);
    return locked;
  });
}

export async function updateJournalEntry(
  input: JournalEntryUpdateInput,
): Promise<JournalActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: signedOutSaveMessage };

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { entryId, timelapseIds, unrecordedSeconds, ...fields } = parsed.data;

  const loaded = await loadOwnEntry(entryId, user.id);
  if ("error" in loaded) return { error: loaded.error };

  const attached = await attachLapsesToEntry({
    userId: user.id,
    entryId: loaded.entry.id,
    timelapseIds,
    unrecordedSeconds,
  });
  if (!attached.ok) return { error: attached.error };

  const locked = await writeUnlessShipped(user.id, loaded.entry, (tx) =>
    tx.journalEntry.update({ where: { id: loaded.entry.id }, data: fields }),
  );
  if (locked) return { error: locked };

  refresh();
  return { ok: "Entry saved.", entryId: loaded.entry.id };
}

export async function deleteJournalEntry(
  entryId: string,
): Promise<JournalActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) return { error: signedOutDeleteMessage };

  const loaded = await loadOwnEntry(String(entryId ?? ""), user.id);
  if ("error" in loaded) return { error: loaded.error };

  const locked = await writeUnlessShipped(user.id, loaded.entry, (tx) =>
    tx.journalEntry.delete({ where: { id: loaded.entry.id } }),
  );
  if (locked) return { error: locked };

  refresh();
  return { ok: "Entry deleted." };
}
