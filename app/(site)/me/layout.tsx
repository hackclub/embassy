export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import ClaimGate from "./profile/ClaimGate";
import MeBackdrop from "./skin/MeBackdrop";

export default async function MeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  return (
    <div className="-mt-[var(--site-header-h,80px)] min-h-full bg-white dark:bg-[#0b0c0c]">
      <MeBackdrop className="px-4 pb-10 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
        {children}
        <ClaimGate userId={user.id} />
      </MeBackdrop>
    </div>
  );
}
