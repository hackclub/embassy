import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { pickGreeting } from "@/lib/pixel/greeting";
import MeNav from "./MeNav";
import HomeCards from "./HomeCards";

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

      <Link
        href="/wrapped"
        className="relative mt-6 flex items-center justify-between gap-3 overflow-hidden rounded-3xl bg-gradient-to-br from-pink-700 to-orange-700 px-6 py-4 font-sans text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-10 size-32 rounded-full bg-white/25 blur-2xl"
        />
        <span className="relative text-2xl font-black leading-tight tracking-tight">
          your 2026 wrapped
        </span>
        <span className="relative text-sm font-bold">take a look</span>
      </Link>

      <HomeCards userId={user.id} />
    </>
  );
}
