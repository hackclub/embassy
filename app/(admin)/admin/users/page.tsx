import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import AdminUsersClient from "./UsersClient";

export default async function AdminUsersPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      ...(canViewPII ? { name: true } : { name: false }),
      email: true,
      role: true,
      slackId: true,
      hcaId: true,
      createdAt: true,
      _count: { select: { createdOrders: true, orgs: true } },
    },
  });

  const userRows = users.map((u) => ({
    id: u.id,
    name: u.name ?? null,
    email: u.email,
    role: u.role,
    slackId: u.slackId,
    hcaId: u.hcaId,
    createdAt: u.createdAt.toISOString(),
    _count: u._count,
  }));

  return <AdminUsersClient initialUsers={userRows} canViewPII={canViewPII} />;
}
