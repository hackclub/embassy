import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import IntentLink from "@/app/components/IntentLink";
import { avatarProxyUrl, resolveAvatarSource } from "@/lib/avatar";
import MeTabs from "./MeTabs";
import LeaderboardAvatar from "./leaderboard/LeaderboardAvatar";

export default async function MeNav() {
  const user = await getCurrentUserWithRole();
  const profile = user
    ? await prisma.user.findUnique({
        where: { id: user.id },
        select: {
          image: true,
          slackId: true,
          makerProfile: { select: { username: true } },
        },
      })
    : null;

  const avatarSource = profile ? resolveAvatarSource(profile) : null;

  const adminLink =
    user && hasRole(user.role, "ADMIN") ? (
      <IntentLink
        href="/admin"
        aria-label="Admin panel"
        className="me-admin-btn min-h-11 items-center"
      >
        <span className="me-admin-btn__label">admin</span>
      </IntentLink>
    ) : null;

  const avatar = user ? (
    <LeaderboardAvatar
      name="?"
      src={avatarSource ? avatarProxyUrl(profile?.slackId ?? user.id, avatarSource) : null}
      sizeClass="size-8"
    />
  ) : null;

  const username = profile?.makerProfile?.username ?? null;

  return <MeTabs adminLink={adminLink} avatar={avatar} username={username} />;
}
