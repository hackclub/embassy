import { redirect } from "next/navigation";
import { requireSuperadminPage } from "@/lib/guards";

export default async function AdminGrantsPage() {
  await requireSuperadminPage();
  redirect("/admin/shop/fulfillment?queue=grants");
}
