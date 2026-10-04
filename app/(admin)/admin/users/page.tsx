import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import AdminUsersClient from "./UsersClient";

export default async function AdminUsersPage() {
  const user = await requireAdminPage();

  // `requireAdminPage()` clears the ADMIN bar. A user's legal name is a
  // separate, higher tier — SUPERADMIN only.
  const canViewPII = hasPIIAccess(user.role);

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      // `name` may hold a legal name. Gated in the query rather than at render:
      // these rows are a prop on a client component, so masking after the fetch
      // would still put the name in the RSC payload the browser receives.
      ...(canViewPII ? { name: true } : { name: false }),
      email: true,
      role: true,
      slackId: true,
      hcaId: true,
      createdAt: true,
      _count: { select: { createdOrders: true, orgs: true } },
    },
  });

  // A column selected as `false` comes back absent; normalize so the row shape
  // matches the client's type and `name` is simply null for a non-superadmin.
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
