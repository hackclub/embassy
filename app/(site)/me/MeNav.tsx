import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import Link from "next/link";
import { avatarProxyUrl, resolveAvatarSource } from "@/lib/avatar";
import MeTabs from "./MeTabs";
import LeaderboardAvatar from "./leaderboard/LeaderboardAvatar";

export default async function MeNav() {
  const user = await getCurrentUserWithRole();
  const profile = user
    ? await prisma.user.findUnique({
        where: { id: user.id },
        select: { image: true, slackId: true },
      })
    : null;

  const avatarSource = profile ? resolveAvatarSource(profile) : null;

  const adminLink =
    user && hasRole(user.role, "ADMIN") ? (
      <Link
        href="/admin"
        aria-label="Admin panel"
        className="me-admin-btn min-h-11 items-center"
      >
        <span className="me-admin-btn__label">admin</span>
      </Link>
    ) : null;

  const avatar = user ? (
    <Link
      href="/me/settings"
      aria-label="Settings"
      className="flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
    >
      <LeaderboardAvatar
        name="?"
        src={avatarSource ? avatarProxyUrl(profile?.slackId ?? user.id, avatarSource) : null}
      />
    </Link>
  ) : null;

  return <MeTabs tone="cream" trailing={<>{adminLink}{avatar}</>} />;
}
