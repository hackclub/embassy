import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";

export default async function AdminRolesPage() {
  const user = await getCurrentUserWithRole();

  if (!user || !hasRole(user.role, "SUPERADMIN")) {
    redirect("/admin");
  }

  // Roles live per-user; this URL is kept alive as a forward.
  redirect("/admin/users");
}
