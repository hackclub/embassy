import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { pickGreeting } from "@/lib/pixel/greeting";
import MeNav from "./MeNav";
import HomeCards from "./HomeCards";
import OnboardingChecklist from "./OnboardingChecklist";
import { Suspense } from "react";

export default async function MeHome() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true, displayName: true },
  });
  const selfName = dbUser?.displayName ?? dbUser?.name ?? null;
  const firstName = selfName ? (selfName.split(" ")[0] ?? null) : null;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
      </header>

      <MeNav />
      <Suspense fallback={null}>
        <OnboardingChecklist userId={user.id} />
      </Suspense>
      <HomeCards userId={user.id} />
    </>
  );
}
