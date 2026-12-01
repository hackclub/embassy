import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import AdminOrganizersClient from "./OrganizersClient";

export default async function AdminOrganizersPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const members = await prisma.orgMember.findMany({
    orderBy: { org: { name: "asc" } },
    include: {
      org: { select: { name: true, id: true } },
      user: {
        select: {
          ...nameSelectFor(canViewPII),
          email: true,
          role: true,
          id: true,
        },
      },
    },
  });

  const slackNames = await slackNamesFor(members.map((m) => m.user.slackId));

  const rows = members.map((m) => ({
    ...m,
    user: {
      id: m.user.id,
      name: viewerName(m.user, slackNames, canViewPII, "Unnamed"),
      email: m.user.email,
      role: m.user.role,
    },
  }));

  return <AdminOrganizersClient initialOrganizers={rows} />;
}