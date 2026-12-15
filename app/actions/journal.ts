"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { httpUrlSchema } from "@/lib/http-url";
import { attachLapsesToEntry } from "@/lib/journal-lapse";
import { projectEditState } from "@/lib/journal-entries";
import { lapseMaxClipsPerEntry } from "@/lib/lapse";
import { projectTrackIsHardware } from "@/lib/project-track";

const signInUrl = "/api/auth/signin?callbackUrl=/me";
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

const lockedMessage =
  "This project is under review, so its journal can't be changed right now.";
const shippedMessage =
  "This entry was already part of a submission, so it can't be changed.";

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
  if (!user) redirect(signInUrl);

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

  const state = await projectEditState(project.id);
  if (state.underReview) return { error: lockedMessage };

  const entry = await prisma.journalEntry.create({
    data: { ...fields, userId: user.id, projectId: project.id },
    select: { id: true },
  });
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
  const state = await projectEditState(entry.projectId);
  if (state.underReview) return { error: lockedMessage } as const;
  if (state.shippedAt && entry.createdAt <= state.shippedAt) {
    return { error: shippedMessage } as const;
  }
  return { entry } as const;
}

export async function updateJournalEntry(
  input: JournalEntryUpdateInput,
): Promise<JournalActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(signInUrl);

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

  await prisma.journalEntry.update({
    where: { id: loaded.entry.id },
    data: fields,
  });

  refresh();
  return { ok: "Entry saved.", entryId: loaded.entry.id };
}

export async function deleteJournalEntry(
  entryId: string,
): Promise<JournalActionResult> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(signInUrl);

  const loaded = await loadOwnEntry(String(entryId ?? ""), user.id);
  if ("error" in loaded) return { error: loaded.error };

  await prisma.journalEntry.delete({ where: { id: loaded.entry.id } });

  refresh();
  return { ok: "Entry deleted." };
}
