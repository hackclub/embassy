import { prisma } from "@/lib/prisma";
import { hasPIIAccess, hasRole, isSuperadminEmail } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { redirect } from "next/navigation";
import { ROLE_LABEL, Role } from "@/lib/org";
import { getBalance, getTransactionHistory } from "@/lib/services/credits.service";
import PageHeader from "@/components/console/page-header";
import ServerTable from "@/components/console/server-table";
import StatusBadge from "@/components/console/status-badge";
import {
  mapOrderStateToVariant,
  mapUserRoleToVariant,
} from "@/components/console/status-variant";
import Link from "next/link";
import AdjustCreditsForm from "./AdjustCreditsForm";
import RoleEditorForm from "./RoleEditorForm";
import BanUserForm from "./BanUserForm";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { avatarProxyUrl, resolveAvatarSource } from "@/lib/avatar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function dateLabel(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function dateTimeLabel(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default async function AdminUserDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const { id } = await params;

  const canViewPII = hasPIIAccess(user.role);

  const targetUser = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      ...(canViewPII ? { name: true } : { name: false }),
      email: true,
      emailVerified: true,
      role: true,
      slackId: true,
      hcaId: true,
      image: true,
      bannedAt: true,
      bannedReason: true,
      createdAt: true,
      orgs: { include: { org: { select: { name: true, slug: true, id: true } } } },
      organizerYSWSes: {
        include: {
          ysws: { select: { name: true, slug: true, isActive: true, id: true } },
          org: { select: { name: true, slug: true, id: true } },
        },
      },
      createdOrders: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          ...(canViewPII ? { recipientName: true } : { recipientName: false }),
          status: true,
          currentState: true,
          createdAt: true,
          org: { select: { name: true, id: true } },
          ysws: { select: { name: true, id: true } },
        },
      },
      receivedOrders: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          currentState: true,
          createdAt: true,
          org: { select: { name: true, id: true } },
          ysws: { select: { name: true, id: true } },
        },
      },
      projects: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          doubleDipYsws: true,
          doubleDipMatchedOn: true,
          doubleDipCheckedAt: true,
        },
      },
    },
  });

  if (!targetUser) {
    redirect("/admin/users");
  }

  const legalName = (targetUser as { name?: string | null }).name ?? null;
  const preferredName =
    (targetUser as { displayName?: string | null }).displayName ?? null;

  const displayName =
    preferredName ?? legalName ?? targetUser.email ?? "User";
  const initials = (legalName ?? displayName)
    .split(/\s+/)
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const avatarSource = resolveAvatarSource({
    image: targetUser.image,
    slackId: targetUser.slackId,
  });
  const avatarUrl =
    avatarSource && targetUser.slackId
      ? avatarProxyUrl(targetUser.slackId, avatarSource)
      : null;

  const [balance, transactions] = await Promise.all([
    getBalance(id),
    getTransactionHistory(id, 10),
  ]);

  const projects = targetUser.projects;
  const dipMatches = projects.filter((p) => p.doubleDipYsws !== null);
  const dipUnchecked = projects.filter((p) => p.doubleDipCheckedAt === null);
  const dipLastChecked = projects.reduce<Date | null>(
    (latest, p) =>
      p.doubleDipCheckedAt && (!latest || p.doubleDipCheckedAt > latest)
        ? p.doubleDipCheckedAt
        : latest,
    null,
  );

  return (
    <>
      <div className="mb-6 flex items-center gap-4">
        <Avatar className="size-12">
          {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
          <AvatarFallback className="bg-govuk-grey-1 text-govuk-black">
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <PageHeader
            className="mb-0 space-y-1"
            title={displayName}
            description={targetUser.email ?? undefined}
            backHref="/admin/users"
            backLabel="Back to users"
          />
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Account</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Status
                  </dt>
                  <dd className="mt-1">
                    <StatusBadge
                      variant={
                        targetUser.emailVerified ? "active" : "inactive"
                      }
                      label={
                        targetUser.emailVerified ? "Verified" : "Unverified"
                      }
                    />
                  </dd>
                </div>
                {targetUser.bannedAt ? (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Ban
                    </dt>
                    <dd className="mt-1 text-sm">
                      <span className="font-medium text-destructive">
                        Banned {dateLabel(targetUser.bannedAt)}
                      </span>
                      {targetUser.bannedReason ? `: ${targetUser.bannedReason}` : null}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Global role
                  </dt>
                  <dd className="mt-1">
                    <StatusBadge
                      variant={mapUserRoleToVariant(targetUser.role as Role)}
                      label={ROLE_LABEL[targetUser.role as Role]}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Joined
                  </dt>
                  <dd className="mt-1 text-sm font-medium">
                    {dateLabel(targetUser.createdAt)}
                  </dd>
                </div>
                {targetUser.slackId && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Slack ID
                    </dt>
                    <dd className="mt-1 font-mono text-sm">
                      {targetUser.slackId}
                    </dd>
                  </div>
                )}
                {targetUser.hcaId && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      HCA ID
                    </dt>
                    <dd className="mt-1 font-mono text-sm">
                      {targetUser.hcaId}
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          {projects.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Double-dip check</CardTitle>
                <CardDescription>
                  Whether any of this maker&apos;s projects match an approved
                  entry in another YSWS programme. Recorded for review only Not set it
                  never blocks a submission.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {dipMatches.length > 0 ? (
                  <ul role="list" className="space-y-1.5">
                    {dipMatches.map((p) => (
                      <li key={p.id} className="text-sm">
                        <Link
                          href={`/admin/projects/${p.id}`}
                          className="font-mono underline-offset-4 hover:underline"
                        >
                          {p.id.slice(0, 8)}…
                        </Link>{" "}
                        matches an approved entry in{" "}
                        <span className="font-medium text-destructive">
                          {p.doubleDipYsws}
                        </span>{" "}
                        ({p.doubleDipMatchedOn}).
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No project of theirs matches an approved entry in another
                    YSWS programme.
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  {dipLastChecked
                    ? `Last checked ${dateTimeLabel(dipLastChecked)}.`
                    : "Never checked."}
                </p>
                {dipUnchecked.length > 0 && (
                  <p className="text-sm text-destructive">
                    {dipUnchecked.length} project
                    {dipUnchecked.length === 1 ? " has" : "s have"} never been
                    checked. Re-check from the project page before treating that
                    as a clean result.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {targetUser.organizerYSWSes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>YSWS memberships</CardTitle>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "ysws",
                      header: "YSWS",
                      render: (m: (typeof targetUser.organizerYSWSes)[number]) => (
                        <Link
                          href={`/admin/yswses/${m.yswsId}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {m.ysws?.name ?? "Not set"}
                        </Link>
                      ),
                    },
                    {
                      key: "org",
                      header: "Org",
                      render: (m: (typeof targetUser.organizerYSWSes)[number]) =>
                        m.org?.name ?? "Not set",
                    },
                    {
                      key: "role",
                      header: "Role",
                      render: (m: (typeof targetUser.organizerYSWSes)[number]) => (
                        <StatusBadge
                          variant={m.role === "OWNER" ? "in-progress" : "ready"}
                          label={m.role === "OWNER" ? "Owner" : "Organizer"}
                        />
                      ),
                    },
                    {
                      key: "active",
                      header: "Active",
                      render: (m: (typeof targetUser.organizerYSWSes)[number]) => (
                        <StatusBadge
                          variant={
                            m.ysws?.isActive ? "active" : "inactive"
                          }
                          label={m.ysws?.isActive ? "Yes" : "No"}
                        />
                      ),
                    },
                  ]}
                  data={targetUser.organizerYSWSes}
                  rowKey="id"
                  emptyMessage="No YSWS memberships."
                />
              </CardContent>
            </Card>
          )}

          {targetUser.orgs.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Org memberships</CardTitle>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "org",
                      header: "Org",
                      render: (m: (typeof targetUser.orgs)[number]) =>
                        m.org?.name ?? "Not set",
                    },
                    {
                      key: "role",
                      header: "Role",
                      render: (m: (typeof targetUser.orgs)[number]) => (
                        <StatusBadge
                          variant={m.role === "OWNER" ? "in-progress" : "ready"}
                          label={m.role === "OWNER" ? "Owner" : "Organizer"}
                        />
                      ),
                    },
                  ]}
                  data={targetUser.orgs}
                  rowKey="id"
                  emptyMessage="No org memberships."
                />
              </CardContent>
            </Card>
          )}

          {transactions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Credit history</CardTitle>
                <CardDescription>
                  Latest 10 movements on this balance.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "amount",
                      header: "Amount",
                      render: (t: (typeof transactions)[number]) => (
                        <span
                          className={`font-semibold tabular-nums ${
                            t.amount > 0 ? "text-govuk-green" : "text-destructive"
                          }`}
                        >
                          {t.amount > 0 ? "+" : ""}
                          {t.amount}
                        </span>
                      ),
                    },
                    {
                      key: "type",
                      header: "Type",
                      render: (t: (typeof transactions)[number]) => t.type,
                    },
                    {
                      key: "description",
                      header: "Note",
                      render: (t: (typeof transactions)[number]) =>
                        t.description ?? "Not set",
                    },
                    {
                      key: "created",
                      header: "Created",
                      render: (t: (typeof transactions)[number]) =>
                        dateTimeLabel(t.createdAt),
                    },
                  ]}
                  data={transactions}
                  rowKey="id"
                  emptyMessage="No credit movements yet."
                />
              </CardContent>
            </Card>
          )}

          {targetUser.createdOrders.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Created orders</CardTitle>
                <CardDescription>
                  Latest 10 orders created by this user.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "id",
                      header: "Order",
                      render: (o: (typeof targetUser.createdOrders)[number]) => (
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
                      render: (o: (typeof targetUser.createdOrders)[number]) =>
                        o.recipientName ?? "Not set",
                    },
                    {
                      key: "ysws",
                      header: "YSWS",
                      render: (o: (typeof targetUser.createdOrders)[number]) =>
                        o.ysws?.name ?? o.org.name,
                    },
                    {
                      key: "state",
                      header: "State",
                      render: (o: (typeof targetUser.createdOrders)[number]) => (
                        <StatusBadge
                          variant={mapOrderStateToVariant(o.currentState)}
                        />
                      ),
                    },
                    {
                      key: "created",
                      header: "Created",
                      render: (o: (typeof targetUser.createdOrders)[number]) =>
                        dateLabel(o.createdAt),
                    },
                  ]}
                  data={targetUser.createdOrders}
                  rowKey="id"
                  emptyMessage="No created orders."
                />
              </CardContent>
            </Card>
          )}

          {targetUser.receivedOrders.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Passport orders received</CardTitle>
                <CardDescription>
                  Latest 10 orders where this user is the recipient.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "id",
                      header: "Order",
                      render: (o: (typeof targetUser.receivedOrders)[number]) => (
                        <Link
                          href={`/admin/orders/${o.id}`}
                          className="font-mono text-sm underline-offset-4 hover:underline"
                        >
                          {o.id.slice(0, 8)}…
                        </Link>
                      ),
                    },
                    {
                      key: "ysws",
                      header: "YSWS",
                      render: (o: (typeof targetUser.receivedOrders)[number]) =>
                        o.ysws?.name ?? o.org.name,
                    },
                    {
                      key: "state",
                      header: "State",
                      render: (o: (typeof targetUser.receivedOrders)[number]) => (
                        <StatusBadge
                          variant={mapOrderStateToVariant(o.currentState)}
                        />
                      ),
                    },
                    {
                      key: "created",
                      header: "Created",
                      render: (o: (typeof targetUser.receivedOrders)[number]) =>
                        dateLabel(o.createdAt),
                    },
                  ]}
                  data={targetUser.receivedOrders}
                  rowKey="id"
                  emptyMessage="No received orders."
                />
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>Credits</CardTitle>
            </CardHeader>
            <CardContent>
              <AdjustCreditsForm userId={id} balance={balance} />
              <a
                href={`/admin/users/${id}/ledger`}
                download
                className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4 w-full" })}
              >
                Download stamp ledger (CSV)
              </a>
            </CardContent>
          </Card>
          {hasRole(user.role, "SUPERADMIN") && (
            <Card>
              <CardHeader>
                <CardTitle>{targetUser.bannedAt ? "Ban" : "Ban user"}</CardTitle>
                <CardDescription>
                  Superadmin only. Every change is written to the audit log.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <BanUserForm
                  userId={targetUser.id}
                  isBanned={targetUser.bannedAt !== null}
                  bannedReason={targetUser.bannedReason}
                  isSelf={targetUser.id === user.id}
                />
              </CardContent>
            </Card>
          )}
          {hasRole(user.role, "SUPERADMIN") && targetUser.email && (
            <Card>
              <CardHeader>
                <CardTitle>Change role</CardTitle>
                <CardDescription>
                  Superadmin only. Every change is written to the audit log.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <RoleEditorForm
                  email={targetUser.email}
                  currentRole={targetUser.role}
                  isSelf={targetUser.id === user.id}
                  envEscalated={isSuperadminEmail(targetUser.email)}
                />
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
