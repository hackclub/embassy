import { BoxesIcon, ClockIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import MetricTile from "@/components/console/MetricTile";
import IssuePassportAdminForm from "../IssuePassportAdminForm";

function weekAgo(): Date {
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
}

const nextSteps = [
  "The recipient gets an email with a private link.",
  "They confirm their details and shipping address.",
  "The order moves into fulfillment once details are complete.",
];

export default async function AdminCreateOrderPage() {
  const user = await requireAdminPage();
  const scope = await orgScopeForActor(user);

  const [orgs, totalOrders, recentOrders] = await Promise.all([
    prisma.org.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
    prisma.passportOrder.count({
      where: { ...orgScopeWhere(scope), archivedAt: null },
    }),
    prisma.passportOrder.count({
      where: { ...orgScopeWhere(scope), archivedAt: null, createdAt: { gte: weekAgo() } },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Create passport order"
        description="Manually create a passport order for a specific recipient. Each order is for one participant."
        backHref="/admin/orders"
        backLabel="Back to orders"
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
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

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <MetricTile
              label="Open orders"
              value={totalOrders}
              icon={BoxesIcon}
              href="/admin/orders"
            />
            <MetricTile
              label="Last 7 days"
              value={recentOrders}
              icon={ClockIcon}
            />
          </div>
          <Section title="What happens next">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              {nextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
