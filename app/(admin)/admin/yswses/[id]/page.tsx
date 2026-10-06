import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess, orgScopeForActor, orgScopeWhere, redactForRole } from "@/lib/org";
import { preferredName } from "@/lib/user-name";
import { redirect } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import ServerTable from "@/components/console/server-table";
import StatusBadge from "@/components/console/status-badge";
import {
  mapOrderStateToVariant,
  mapYSWSActiveToVariant,
} from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlusIcon } from "lucide-react";

function dateLabel(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function DescriptionList({
  items,
}: {
  items: { label: string; value: React.ReactNode }[];
}) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {item.label}
          </dt>
          <dd className="mt-1 text-sm font-medium">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AdminYSWSDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const { id } = await params;

  const canViewPII = hasPIIAccess(user.role);

  const ysws = await prisma.ySWS.findFirst({
    where: { id, ...orgScopeWhere(await orgScopeForActor(user), "orgId") },
    include: {
      org: { select: { name: true, slug: true, id: true } },
      organizerMemberships: {
        include: {
          user: {
            select: {
              ...(canViewPII ? { name: true } : { name: false }),
              displayName: true,
              email: true,
              role: true,
              id: true,
            },
          },
          org: { select: { name: true, id: true } },
        },
      },
      orders: {
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          org: { select: { name: true, id: true } },
          user: {
            select: {
              ...(canViewPII ? { name: true } : { name: false }),
              email: true,
              id: true,
            },
          },
        },
      },
    },
  });

  if (!ysws) {
    redirect("/admin/yswses");
  }

  const organizerRows = ysws.organizerMemberships.map((m) => ({
    ...m,
    user: {
      id: m.user.id,
      displayName: m.user.displayName ?? null,
      name: (m.user as { name?: string | null }).name ?? null,
      email: m.user.email,
      role: m.user.role,
    },
  }));

  return (
    <>
      <PageHeader
        title={ysws.name}
        description={`${ysws.organizerMemberships.length} organizer${
          ysws.organizerMemberships.length === 1 ? "" : "s"
        } · ${ysws.orders.length} recent order${
          ysws.orders.length === 1 ? "" : "s"
        }`}
        backHref="/admin/yswses"
        backLabel="Back to YSWSes"
        actions={<StatusBadge variant={mapYSWSActiveToVariant(ysws.isActive)} />}
      />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList
                items={[
                  {
                    label: "Status",
                    value: (
                      <StatusBadge
                        variant={mapYSWSActiveToVariant(ysws.isActive)}
                        label={ysws.isActive ? "Active" : "Inactive"}
                      />
                    ),
                  },
                  { label: "Org", value: ysws.org?.name ?? "Not set" },
                  {
                    label: "Slug",
                    value: (
                      <span className="font-mono text-sm">{ysws.slug}</span>
                    ),
                  },
                  {
                    label: "API key",
                    value: (
                      <span className="font-mono text-sm break-all">
                        {user.role === "SUPERADMIN"
                          ? ysws.apiKeyDisplay || "••••"
                          : ysws.apiKeyDisplay
                            ? "wom_" + "•".repeat(24)
                            : "Not set"}
                      </span>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>

          {ysws.organizerMemberships.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Organizers</CardTitle>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "user",
                      header: "Organizer",
                      render: (m: (typeof organizerRows)[number]) => (
                        <Link
                          href={`/admin/users/${m.user.id}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {preferredName(m.user)}
                        </Link>
                      ),
                    },
                    {
                      key: "email",
                      header: "Email",
                      render: (m: (typeof organizerRows)[number]) =>
                        m.user.email ?? "Not set",
                    },
                    {
                      key: "role",
                      header: "Role",
                      render: (m: (typeof organizerRows)[number]) => (
                        <StatusBadge
                          variant={m.role === "OWNER" ? "in-progress" : "ready"}
                          label={m.role === "OWNER" ? "Owner" : "Organizer"}
                        />
                      ),
                    },
                    {
                      key: "org",
                      header: "Org",
                      render: (m: (typeof organizerRows)[number]) =>
                        m.org?.name ?? "Not set",
                    },
                  ]}
                  data={organizerRows}
                  rowKey="id"
                  emptyMessage="No organizers."
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Recent orders</CardTitle>
              <CardDescription>
                Latest {ysws.orders.length} passport orders for this YSWS.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ServerTable
                columns={[
                  {
                    key: "id",
                    header: "Order",
                    render: (o: (typeof ysws.orders)[number]) => (
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-mono text-sm underline-offset-4 hover:underline"
                      >
                        {o.id.slice(0, 8)}…
                      </Link>
                    ),
                  },
                  {
                    key: "recipient",
                    header: "Recipient",
                    // A recipient name is PII, and this is a scalar column on
                    // the order, so the select above could not withhold it.
                    render: (o: (typeof ysws.orders)[number]) =>
                      redactForRole(o.recipientName, canViewPII) ?? "Not set",
                  },
                  {
                    key: "state",
                    header: "State",
                    render: (o: (typeof ysws.orders)[number]) => (
                      <StatusBadge
                        variant={mapOrderStateToVariant(o.currentState)}
                      />
                    ),
                  },
                  {
                    key: "created",
                    header: "Created",
                    render: (o: (typeof ysws.orders)[number]) =>
                      dateLabel(o.createdAt),
                  },
                ]}
                data={ysws.orders}
                rowKey="id"
                emptyMessage="No orders yet."
              />
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
            </CardHeader>
            <CardContent>
              <Button
                render={<Link href="/admin/create-order" />}
                className="w-full"
              >
                <PlusIcon />
                Create passport order
              </Button>
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
