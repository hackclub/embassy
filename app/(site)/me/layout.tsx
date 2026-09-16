export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import PixelTrail from "@/app/components/PixelTrail";

export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  return (
    <div className="-mt-[72px] min-h-full bg-pix-void md:-mt-[80px]">
      <PixelTrail />
      {children}
    </div>
  );
}
