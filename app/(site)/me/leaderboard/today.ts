import { dayKeyUTC } from "@/lib/daily-streak";
import { fetchClaimedDaySecondsCached } from "@/lib/hackatime";
import { prisma } from "@/lib/prisma";

// hackatime's own count for today, which runs ahead of the synced days
export default async function liveTodaySeconds(
  userId: string,
  accessToken: string,
): Promise<number | null> {
  const claims = await prisma.projectHackatimeClaim.findMany({
    where: { userId },
    select: { name: true },
  });
  return fetchClaimedDaySecondsCached(
    accessToken,
    userId,
    claims.map((claim) => claim.name),
    dayKeyUTC(new Date()),
  );
}
