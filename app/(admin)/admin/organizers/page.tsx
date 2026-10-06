import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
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
          ...(canViewPII ? { name: true } : { name: false }),
          displayName: true,
          email: true,
          role: true,
          id: true,
        },
      },
    },
  });

  const rows = members.map((m) => ({
    ...m,
    user: {
      id: m.user.id,
      displayName: m.user.displayName ?? null,
      name: (m.user as { name?: string | null }).name ?? null,
      email: m.user.email,
      role: m.user.role,
    },
  }));

  return <AdminOrganizersClient initialOrganizers={rows} />;
}