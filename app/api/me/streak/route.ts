import { NextResponse } from "next/server";
import { getCurrentUserWithRole } from "@/lib/org";
import { dayKeyUTC } from "@/lib/daily-streak";
import {
  fetchClaimedDaySecondsCached,
  getLinkedAccount,
} from "@/lib/hackatime";
import { hasJournalDay } from "@/lib/hackatime-days";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

const logger = createLogger({ component: "api-me-streak" });

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUserWithRole();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [linked, claims] = await Promise.all([
      getLinkedAccount(user.id),
      prisma.projectHackatimeClaim.findMany({
        where: { userId: user.id },
        select: { name: true },
      }),
    ]);
    if (!linked) {
      return NextResponse.json({
        doneSeconds: 0,
        journaledToday: false,
        hasClaims: false,
      });
    }

    const now = new Date();
    const dayKey = dayKeyUTC(now);
    const names = claims.map((claim) => claim.name);
    const [doneSeconds, journaledToday] = await Promise.all([
      fetchClaimedDaySecondsCached(linked.accessToken, user.id, names, dayKey),
      hasJournalDay(user.id, dayKey),
    ]);
    if (doneSeconds === null) {
      return NextResponse.json({ error: "Unavailable" }, { status: 503 });
    }

    return NextResponse.json({
      doneSeconds,
      journaledToday,
      hasClaims: names.length > 0,
    });
  } catch (error) {
    // the widget polls this endpoint, so an upstream or database blip is a
    // retryable 503 for the caller, not an unhandled 500.
    logger.warn({ err: error }, "streak read failed");
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
