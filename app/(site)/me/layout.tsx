export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import PixelTrail from "@/app/components/PixelTrail";
import MeBackdrop from "./skin/MeBackdrop";

export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  // Persistent cream shell: the hero (and its glider canvas) mounts once and
  // survives tab switches, so Shop / Leaderboard / Journal share /me's bg.
  return (
    // Pulls back up by whatever the site main reserved for the fixed header,
    // so the hero runs full-bleed underneath it.
    <div className="-mt-[var(--site-header-h,48px)] min-h-full bg-pix-void">
      <PixelTrail />
      <MeBackdrop className="px-4 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
        <div className="pix-on-cream mx-auto max-w-6xl">{children}</div>
      </MeBackdrop>
    </div>
  );
}
