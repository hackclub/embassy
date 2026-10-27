import { dayKeyUTC } from "@/lib/daily-streak";
import { fetchClaimedDaySeconds, getLinkedAccount } from "@/lib/hackatime";
import { hasJournalDay } from "@/lib/hackatime-days";
import { prisma } from "@/lib/prisma";
import StreakBarCard from "./StreakBarCard";

export default async function StreakBar({ userId }: { userId: string }) {
  const linked = await getLinkedAccount(userId);
  if (!linked) return null;

  const claims = await prisma.projectHackatimeClaim.findMany({
    where: { userId },
    select: { name: true },
  });

  const now = new Date();
  const dayKey = dayKeyUTC(now);
  const names = claims.map((claim) => claim.name);
  const [doneSeconds, journaledToday, settings] = await Promise.all([
    fetchClaimedDaySeconds(linked.accessToken, names, dayKey),
    hasJournalDay(userId, dayKey),
    prisma.user.findUnique({
      where: { id: userId },
      select: { slackId: true, streakRemindersEnabled: true },
    }),
  ]);
  if (doneSeconds === null) return null;

  return (
    <StreakBarCard
      initial={{
        doneSeconds,
        journaledToday,
        hasClaims: names.length > 0,
        remindersEnabled: settings?.streakRemindersEnabled ?? false,
        remindersAvailable: Boolean(settings?.slackId),
        nowMs: now.getTime(),
      }}
    />
  );
}
