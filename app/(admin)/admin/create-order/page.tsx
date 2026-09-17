import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import IssuePassportAdminForm from "../IssuePassportAdminForm";

export default async function AdminCreateOrderPage() {
  const user = await getCurrentUserWithRole();

  if (!user || !hasRole(user.role, "ADMIN")) {
    redirect("/admin");
  }

  const orgs = await prisma.org.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true },
  });

  return (
    <>
      <PageHeader
        title="Create passport order"
        description="Manually create a passport order for a specific recipient. Each order is for one participant."
        backHref="/admin/orders"
        backLabel="Back to orders"
      />

      <Section title="Order details">
        {orgs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are no YSWS organizations yet.{" "}
            <Link
              href="/admin/register-organizer"
              className="font-medium underline underline-offset-4 hover:text-foreground"
            >
              Register an organizer
            </Link>{" "}
            first, then come back to create orders.
          </p>
        ) : (
          <IssuePassportAdminForm orgs={orgs} />
        )}
      </Section>
    </>
  );
}
