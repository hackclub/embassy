import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { pickGreeting } from "@/lib/pixel/greeting";
import { slackNamesFor } from "@/lib/viewerNames";
import MeNav from "./MeNav";
import MeHeader from "./MeHeader";
import HomeCards from "./HomeCards";
import GoalCard from "./goal/GoalCard";
import HolidayPresent from "./home/HolidayPresent";
import { loadPresent, presentCookie } from "./home/loadPresent";

export default async function MeHome() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const profile = await prisma.user.findUnique({
    where: { id: user.id },
    select: { slackId: true },
  });
  const slackId = profile?.slackId ?? null;
  const slackName = slackId ? (await slackNamesFor([slackId])).get(slackId) : null;

  const present = await loadPresent(user.id, new Date());

  const header = <MeHeader title={pickGreeting(new Date(), slackName ?? null)} />;

  return (
    <>
      <MeNav />
      {present ? (
        <HolidayPresent freezes={present.freezes} cookie={presentCookie}>
          {header}
        </HolidayPresent>
      ) : (
        header
      )}
      <GoalCard userId={user.id} className="mt-6" />
      <HomeCards userId={user.id} />
    </>
  );
}
