import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";

export default async function AdminRolesPage() {
  const user = await getCurrentUserWithRole();

  if (!user || !hasRole(user.role, "SUPERADMIN")) {
    redirect("/admin");
  }

  // Roles are managed per-user; keep the legacy URL alive by forwarding.
  redirect("/admin/users");
}
