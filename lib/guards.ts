import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole, type Role } from "@/lib/org";

const ADMIN_HOME = "/me";

export async function requireRole(minRole: Role): Promise<
  NonNullable<Awaited<ReturnType<typeof getCurrentUserWithRole>>>
> {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, minRole)) {
    redirect(ADMIN_HOME);
  }
  return user;
}

export async function requireAdminPage() {
  return requireRole("ADMIN");
}

export async function requireSuperadminPage() {
  return requireRole("SUPERADMIN");
}