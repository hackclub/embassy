import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { listOwnTimelapses, lapseMaxClipsPerEntry } from "@/lib/lapse";
import { journalSeconds } from "@/lib/entry-seconds";
import { entryLock } from "@/lib/journal-entries";
import { entriesOfShip, shipsForJournal } from "@/lib/journalWindow";
import { lockSubmissionUser, minimumShipSeconds } from "@/lib/submission-accounting";

export { entrySeconds, journalSeconds, lapsePayload } from "@/lib/entry-seconds";

export type AttachLapsesInput = {
  userId: string;
  entryId: string;
  timelapseIds: string[];
  unrecordedSeconds: number;
};

export type AttachLapsesResult =
  | { ok: true; clipSeconds: number; totalSeconds: number }
  | { ok: false; error: string };

export function shortOfMinimumJournalTime(seconds: number): string | null {
  if (seconds >= minimumShipSeconds) return null;
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return (
    "You need at least 2 hours in your journal entries to submit. " +
    `You have ${Math.floor(minutes / 60)}h ${minutes % 60}m so far.`
  );
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

const clipTakenError =
  "One of those Lapse timelapses is already attached to another journal entry. Each timelapse can only be used once.";

export async function attachLapsesToEntry(
  input: AttachLapsesInput,
): Promise<AttachLapsesResult> {
  const unrecorded = input.unrecordedSeconds;
  if (!Number.isInteger(unrecorded) || unrecorded < 0) {
    return {
      ok: false,
      error: "Time not recorded on Lapse must be zero or more.",
    };
  }
  const ids = [
    ...new Set(input.timelapseIds.map((id) => id.trim()).filter(Boolean)),
  ];
  if (ids.length > lapseMaxClipsPerEntry) {
    return {
      ok: false,
      error: `Attach at most ${lapseMaxClipsPerEntry} timelapses to one journal entry.`,
    };
  }

  const entry = await prisma.journalEntry.findFirst({
    where: { id: input.entryId, userId: input.userId },
    select: { id: true },
  });
  if (!entry) return { ok: false, error: "Journal entry not found." };

  let owned = new Map<string, { name: string; durationSeconds: number }>();
  if (ids.length > 0) {
    const read = await listOwnTimelapses(input.userId);
    if (read.kind === "notLinked") {
      return {
        ok: false,
        error: "Connect your Lapse account before attaching timelapses.",
      };
    }
    if (read.kind === "expired") {
      return {
        ok: false,
        error:
          "Your Lapse connection has expired. Reconnect Lapse, then try again.",
      };
    }
    if (read.kind === "unavailable") {
      return {
        ok: false,
        error: "Couldn't reach Lapse to check your timelapses. Try again soon.",
      };
    }
    owned = new Map(read.timelapses.map((clip) => [clip.id, clip]));
    const unknown = ids.filter((id) => !owned.has(id));
    if (unknown.length > 0) {
      return {
        ok: false,
        error:
          "One of those timelapses isn't in your Lapse account, so it can't be attached.",
      };
    }
  }

  const fetchedAt = new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      await lockSubmissionUser(tx, input.userId);
      const current = await tx.journalEntry.findFirst({
        where: { id: entry.id, userId: input.userId },
        select: { projectId: true, createdAt: true },
      });
      if (!current) return { ok: false as const, error: "Journal entry not found." };
      const locked = await entryLock(tx, current);
      if (locked) return { ok: false as const, error: locked };

      const taken = await tx.journalEntryLapse.findFirst({
        where: {
          lapseTimelapseId: { in: ids },
          NOT: { journalEntryId: entry.id },
        },
        select: { id: true },
      });
      if (taken) return { ok: false as const, error: clipTakenError };

      await tx.journalEntryLapse.deleteMany({
        where: { journalEntryId: entry.id, lapseTimelapseId: { notIn: ids } },
      });
      const kept = await tx.journalEntryLapse.findMany({
        where: { journalEntryId: entry.id },
        select: { lapseTimelapseId: true },
      });
      const keptIds = new Set(kept.map((row) => row.lapseTimelapseId));
      for (const id of ids) {
        const clip = owned.get(id)!;
        const data = {
          durationSeconds: clip.durationSeconds,
          name: clip.name,
          fetchedAt,
        };
        if (keptIds.has(id)) {
          await tx.journalEntryLapse.update({
            where: { lapseTimelapseId: id },
            data,
          });
        } else {
          await tx.journalEntryLapse.create({
            data: { journalEntryId: entry.id, lapseTimelapseId: id, ...data },
          });
        }
      }
      await tx.journalEntry.update({
        where: { id: entry.id },
        data: { unrecordedSeconds: unrecorded },
      });
      const clipSeconds = ids.reduce(
        (sum, id) => sum + owned.get(id)!.durationSeconds,
        0,
      );
      return {
        ok: true as const,
        clipSeconds,
        totalSeconds: clipSeconds + unrecorded,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: clipTakenError };
    throw error;
  }
}

export async function hardwareJournalSeconds(
  userId: string,
  projectId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<{ seconds: number; entries: number; unclear: boolean; newestAt: Date | null }> {
  const rows = await db.journalEntry.findMany({
    where: { userId, projectId },
    select: {
      createdAt: true,
      updatedAt: true,
      unrecordedSeconds: true,
      lapses: { select: { durationSeconds: true, createdAt: true } },
    },
  });
  const ships = rows.length > 0 ? await shipsForJournal(db, userId, projectId) : [];
  const { counted, unclear } = entriesOfShip(rows, ships, null);
  const times = counted.flatMap((entry) => [
    +entry.createdAt,
    +entry.updatedAt,
    ...entry.lapses.map((clip) => +clip.createdAt),
  ]);
  return {
    newestAt: times.length > 0 ? new Date(Math.max(...times)) : null,
    seconds: journalSeconds(counted),
    entries: counted.length,
    unclear: unclear.length > 0,
  };
}
