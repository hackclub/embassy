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
          email: true,
          role: true,
          id: true,
        },
      },
    },
  });

  return <AdminOrganizersClient initialOrganizers={members} />;
}