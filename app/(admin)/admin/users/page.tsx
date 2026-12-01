import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { avatarProxyUrl, resolveAvatarSource } from "@/lib/avatar";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import AdminUsersClient from "./UsersClient";

export default async function AdminUsersPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      ...nameSelectFor(canViewPII),
      email: true,
      role: true,
      hcaId: true,
      createdAt: true,
      _count: { select: { createdOrders: true, orgs: true } },
    },
  });

  const slackNames = await slackNamesFor(users.map((u) => u.slackId));

  const userRows = users.map((u) => {
    const source = resolveAvatarSource({ image: null, slackId: u.slackId });
    return {
      id: u.id,
      name: u.name ?? null,
      displayName: viewerName(u, slackNames, canViewPII, "Unnamed"),
      email: u.email,
      role: u.role,
      slackId: u.slackId,
      hcaId: u.hcaId,
      avatarUrl: source && u.slackId ? avatarProxyUrl(u.slackId, source) : null,
      createdAt: u.createdAt.toISOString(),
      _count: u._count,
    };
  });

  return <AdminUsersClient initialUsers={userRows} canViewPII={canViewPII} />;
}
