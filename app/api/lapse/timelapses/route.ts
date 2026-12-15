import { NextResponse } from "next/server";
import {
  rateLimit,
  RATE_LIMITS,
  createRateLimitResponse,
} from "@/lib/rate-limit";
import { getActiveUser } from "@/lib/active-user";
import { isLapseConfigured, listOwnTimelapses } from "@/lib/lapse";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const user = await getActiveUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = await rateLimit(request, RATE_LIMITS.auth);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many requests. Try again in a few minutes.",
    );
  }

  if (!isLapseConfigured()) return NextResponse.json({ configured: false });

  const read = await listOwnTimelapses(user.id);
  if (read.kind === "notLinked") {
    return NextResponse.json({
      configured: true,
      linked: false,
      timelapses: [],
    });
  }
  if (read.kind === "expired") {
    return NextResponse.json({
      configured: true,
      linked: false,
      expired: true,
      timelapses: [],
    });
  }
  if (read.kind === "unavailable") {
    return NextResponse.json({
      configured: true,
      linked: true,
      unavailable: true,
      timelapses: [],
    });
  }

  const taken = await prisma.journalEntryLapse.findMany({
    where: { lapseTimelapseId: { in: read.timelapses.map((clip) => clip.id) } },
    select: {
      lapseTimelapseId: true,
      journalEntryId: true,
      journalEntry: { select: { userId: true } },
    },
  });
  const attachedClips = new Set(taken.map((row) => row.lapseTimelapseId));
  const ownEntryByClip = new Map(
    taken
      .filter((row) => row.journalEntry.userId === user.id)
      .map((row) => [row.lapseTimelapseId, row.journalEntryId]),
  );
  const timelapses = read.timelapses.map((clip) => ({
    ...clip,
    attached: attachedClips.has(clip.id),
    attachedEntryId: ownEntryByClip.get(clip.id) ?? null,
  }));
  return NextResponse.json({ configured: true, linked: true, timelapses });
}
