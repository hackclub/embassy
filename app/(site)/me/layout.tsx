export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import MeBackdrop from "./skin/MeBackdrop";

export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  return (
    <div className="-mt-[var(--site-header-h,48px)] min-h-full bg-white">
      <MeBackdrop className="px-4 pt-24 sm:px-10 md:px-24 lg:px-40 md:pt-28">
        <div className="pix-on-cream mx-auto max-w-7xl">{children}</div>
      </MeBackdrop>
    </div>
  );
}
