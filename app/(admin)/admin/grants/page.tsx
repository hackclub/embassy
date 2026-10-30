import { requireSuperadminPage } from "@/lib/guards";
import { listExportableGrants } from "@/lib/services/grant-export.service";
import GrantExportClient from "./GrantExportClient";

export default async function AdminGrantsPage() {
  await requireSuperadminPage();
  const rows = await listExportableGrants();
  return <GrantExportClient rows={rows} />;
}
