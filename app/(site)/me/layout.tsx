export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import PixelTrail from "@/app/components/PixelTrail";
import GliderHero from "./skin/GliderHero";

export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  // Persistent cream shell: the hero (and its glider canvas) mounts once and
  // survives tab switches, so Shop / Leaderboard / Journal share /me's bg.
  return (
    <div className="-mt-[72px] min-h-full bg-pix-void md:-mt-[80px]">
      <PixelTrail />
      <GliderHero
        className="px-4 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28"
        tone="govuk"
        dither={false}
      >
        <div className="pix-on-cream mx-auto max-w-6xl">{children}</div>
      </GliderHero>
    </div>
  );
}
