import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { getBaseUrl } from "@/lib/base-url";
import { loadWrapped } from "./loadWrapped";
import { demoShareCode, wrappedShareCode } from "./shareCode";
import { demoWrappedStats, parseWrappedDemo } from "./wrappedDemo";
import WrappedExperience from "./WrappedExperience";

export const dynamic = "force-dynamic";
export const metadata = { title: "Wrapped" };

export default async function WrappedPage({
  searchParams
}: {
  searchParams: Promise<{ demo?: string | string[] }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/wrapped");

  const requestedDemo = parseWrappedDemo((await searchParams).demo);
  const demo =
    requestedDemo && (process.env.NODE_ENV !== "production" || hasRole(user.role, "ADMIN"))
      ? requestedDemo
      : null;
  const stats = demo ? demoWrappedStats(demo) : await loadWrapped(user.id);
  const demoSharable = process.env.NODE_ENV !== "production";
  const shareCode = demo ? (demoSharable ? demoShareCode : null) : wrappedShareCode(user.id);
  const shareUrl = shareCode ? `${getBaseUrl()}/wrapped/share/${shareCode}` : null;

  return <WrappedExperience key={demo ?? "real"} stats={stats} demo={demo} shareUrl={shareUrl} />;
}
