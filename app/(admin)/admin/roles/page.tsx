import { requireSuperadminPage } from "@/lib/guards";
import { redirect } from "next/navigation";

export default async function AdminRolesPage() {
  const user = await requireSuperadminPage();

  redirect("/admin/users");
}
