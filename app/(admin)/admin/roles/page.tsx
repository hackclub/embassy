import { requireSuperadminPage } from "@/lib/guards";
import { redirect } from "next/navigation";

export default async function AdminRolesPage() {
  const user = await requireSuperadminPage();

  // Roles live per-user; this URL is kept alive as a forward.
  redirect("/admin/users");
}
