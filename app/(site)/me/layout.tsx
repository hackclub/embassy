export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import MeBackdrop from "./skin/MeBackdrop";
import StreakBar from "./StreakBar";

export default async function MeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  return (
    <div className="-mt-[var(--site-header-h,80px)] min-h-full bg-white">
      <div className="fixed right-4 top-4 z-40">
        <StreakBar userId={user.id} />
      </div>
      <MeBackdrop className="px-4 pb-10 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
        <div className="mx-auto max-w-7xl">{children}</div>
      </MeBackdrop>
    </div>
  );
}
