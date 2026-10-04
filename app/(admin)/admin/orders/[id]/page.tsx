import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess, redactForRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { revealRecipientToken } from "@/lib/recipient-token";
import { redirect } from "next/navigation";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import ServerTable from "@/components/console/server-table";
import StatusBadge from "@/components/console/status-badge";
import {
  mapOrderStateToVariant,
  mapFulfillmentStatusToVariant,
} from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ExternalLinkIcon,
  PencilIcon,
  TruckIcon,
} from "lucide-react";
import ShipmentForm from "./ShipmentForm";

function dateLabel(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function datetimeLabel(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

const TIMELINE_STEPS = [
  { state: "AWAITING_RECIPIENT_DETAILS", label: "Order created", description: "Your passport order has been created. We're waiting for your details." },
  { state: "RECIPIENT_DETAILS_RECEIVED", label: "Recipient details received", description: "We've received your details and are preparing your passport." },
  { state: "DRAFTING", label: "Passport drafting started", description: "Your passport is being drafted by our team." },
  { state: "DRAFT_READY", label: "Draft ready for review", description: "The draft is ready and will be reviewed shortly." },
  { state: "SENT_TO_HQ", label: "Sent to HQ", description: "Your passport has been sent to Hack Club HQ for printing." },
  { state: "RECEIVED_FROM_HQ", label: "Received from HQ", description: "Hack Club HQ has received your passport and is preparing it for shipping." },
  { state: "SHIPPING", label: "Shipped to recipient", description: "Your passport is on its way to you!" },
  { state: "DELIVERED", label: "Delivered", description: "Your passport has been delivered." },
];

function DescriptionList({
  items,
}: {
  items: { label: string; value: React.ReactNode; wide?: boolean }[];
}) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className={item.wide ? "sm:col-span-2" : undefined}>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {item.label}
          </dt>
          <dd className="mt-1 text-sm font-medium">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const { id } = await params;

  // `requireAdminPage()` clears the ADMIN bar; it says nothing about identity
  // data. Legal names, addresses, dates of birth, recipient photos and
  // emergency contacts are a separate, higher tier — SUPERADMIN only.
  const canViewPII = hasPIIAccess(user.role);

  // `name` is the maker's legal name. It is selected only when the caller may
  // read it, because these rows are props on client components: redacting after
  // the fetch would still put the name in the RSC payload the browser receives.
  const order = await prisma.passportOrder.findUnique({
    where: { id },
    include: {
      org: { select: { name: true, slug: true, id: true } },
      ysws: { select: { name: true, slug: true, isActive: true, id: true } },
      user: {
        select: canViewPII
          ? { name: true, email: true, id: true }
          : { name: false, email: true, id: true },
      },
      recipient: {
        select: canViewPII
          ? { name: true, email: true, id: true }
          : { name: false, email: true, id: true },
      },
      recipients: {
        select: {
          ...(canViewPII ? { name: true } : { name: false }),
          email: true,
          createdAt: true,
        },
      },
      versions: { orderBy: { version: "desc" }, take: 5 },
      shipments: { orderBy: { createdAt: "desc" } },
      events: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!order) {
    redirect("/admin/orders");
  }

  // The magic-link token is a bearer credential for the recipient's address,
  // date of birth, emergency contact and photo — opening /recipient/<token>
  // discloses every one of them. Handing it to an ADMIN would route around the
  // whole tier, so decrypting it is gated as PII rather than treated as an
  // ordinary admin field.
  const trackHref = canViewPII
    ? await revealRecipientToken(order.recipientToken)
    : null;

  // The conditional `select` makes Prisma's result a union in which `name` is
  // absent on the non-PII branch. Coerce once, here, so the render code below
  // reads as ordinary nullable data and a null `name` already means "withheld
  // because this caller is not a superadmin".
  const orderUser = order.user as {
    id: string;
    email: string | null;
    name: string | null;
  };

  // `recipientName` is a scalar column on PassportOrder, so the include above
  // cannot withhold it — redact on the way to the view instead.
  const recipientNameForDisplay = redactForRole(order.recipientName, canViewPII);

  const currentStateIndex = TIMELINE_STEPS.findIndex(
    (s) => s.state === order.currentState,
  );
  const yswsLink = order.ysws ? `/admin/yswses/${order.ysws.id}` : null;

  return (
    <>
      <PageHeader
        title={`Order ${id.slice(0, 8)}…`}
        description={`Full ID: ${id}`}
        backHref="/admin/orders"
        backLabel="Back to orders"
        actions={
          <StatusBadge variant={mapOrderStateToVariant(order.currentState)} />
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Order details</CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList
                items={[
                  {
                    label: "YSWS",
                    value: yswsLink ? (
                      <Link
                        href={yswsLink}
                        className="underline-offset-4 hover:underline"
                      >
                        {order.ysws?.name ?? order.org.name}
                      </Link>
                    ) : (
                      // No linked YSWS: an org id would not resolve in the YSWS detail route.
                      order.org.name
                    ),
                  },
                  {
                    label: "Created by",
                    value: order.user ? (
                      <Link
                        href={`/admin/users/${order.user.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {orderUser.name ?? orderUser.email}
                      </Link>
                    ) : (
                      "—"
                    ),
                  },
                  {
                    label: "Fulfillment",
                    value: (
                      <StatusBadge
                        variant={mapFulfillmentStatusToVariant(order.status)}
                      />
                    ),
                  },
                  {
                    label: "Created",
                    value: dateLabel(order.createdAt),
                  },
                  { label: "Updated", value: dateLabel(order.updatedAt) },
                  ...(order.note
                    ? [
                        {
                          label: "Note",
                          value: (
                            <span className="whitespace-pre-wrap font-normal">
                              {order.note}
                            </span>
                          ),
                          wide: true,
                        },
                      ]
                    : []),
                ]}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-6 border-l pl-6">
                {TIMELINE_STEPS.map((step, index) => {
                  const isComplete = index <= currentStateIndex;
                  const isCurrent = index === currentStateIndex;
                  const event = order.events.find(
                    (e: (typeof order.events)[number]) =>
                      e.newState === step.state,
                  );
                  return (
                    <li key={step.state} className="relative">
                      <span
                        aria-hidden="true"
                        className={`absolute top-1 -left-[calc(1.5rem+5px)] size-2.5 rounded-full ring-2 ring-card ${
                          isCurrent
                            ? "bg-hc-red"
                            : isComplete
                              ? "bg-emerald-500"
                              : "bg-zinc-300"
                        }`}
                      />
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <p
                          className={`text-sm font-medium ${
                            isCurrent
                              ? "text-hc-red"
                              : isComplete
                                ? "text-foreground"
                                : "text-muted-foreground"
                          }`}
                        >
                          {step.label}
                        </p>
                        {event && (
                          <span className="text-xs text-muted-foreground">
                            {datetimeLabel(event.createdAt)}
                          </span>
                        )}
                        {isCurrent && (
                          <Badge className="border-hc-red/20 bg-hc-red/10 font-normal normal-case text-hc-red">
                            Current
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {step.description}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recipient</CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList
                items={[
                  { label: "Name", value: recipientNameForDisplay ?? "—" },
                  { label: "Email", value: order.recipientEmail ?? "—" },
                  ...(order.recipientUserId
                    ? [
                        {
                          label: "Linked account",
                          value: (
                            <Link
                              href={`/admin/users/${order.recipientUserId}`}
                              className="underline-offset-4 hover:underline"
                            >
                              View user profile
                            </Link>
                          ),
                          wide: true,
                        },
                      ]
                    : []),
                ]}
              />
            </CardContent>
          </Card>

          {order.versions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Passport versions</CardTitle>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "version",
                      header: "Version",
                      render: (v: (typeof order.versions)[number]) => v.version,
                    },
                    {
                      key: "createdBy",
                      header: "Created by",
                      render: (v: (typeof order.versions)[number]) => v.createdBy,
                    },
                    {
                      key: "createdAt",
                      header: "Created",
                      render: (v: (typeof order.versions)[number]) =>
                        datetimeLabel(v.createdAt),
                    },
                  ]}
                  data={order.versions}
                  rowKey="id"
                  emptyMessage="No passport versions."
                />
              </CardContent>
            </Card>
          )}

          {order.currentState !== "CANCELLED" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TruckIcon className="size-4 text-muted-foreground" />
                  Shipments
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {order.shipments.length > 0 ? (
                  <ServerTable
                    columns={[
                      {
                        key: "trackingNumber",
                        header: "Tracking",
                        render: (s: (typeof order.shipments)[number]) =>
                          s.trackingNumber ?? "—",
                      },
                      {
                        key: "carrier",
                        header: "Carrier",
                        render: (s: (typeof order.shipments)[number]) =>
                          s.carrier ?? "—",
                      },
                      {
                        key: "status",
                        header: "Status",
                        render: (s: (typeof order.shipments)[number]) =>
                          s.status ?? "—",
                      },
                      {
                        key: "shippedAt",
                        header: "Shipped",
                        render: (s: (typeof order.shipments)[number]) =>
                          s.shippedAt ? dateLabel(s.shippedAt) : "—",
                      },
                      {
                        key: "deliveredAt",
                        header: "Delivered",
                        render: (s: (typeof order.shipments)[number]) =>
                          s.deliveredAt ? dateLabel(s.deliveredAt) : "—",
                      },
                    ]}
                    data={order.shipments}
                    rowKey="id"
                    emptyMessage="No shipments."
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No shipments yet.
                  </p>
                )}
                <ShipmentForm orderId={order.id} />
              </CardContent>
            </Card>
          )}

          {order.events.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Activity</CardTitle>
              </CardHeader>
              <CardContent>
                <ServerTable
                  columns={[
                    {
                      key: "createdAt",
                      header: "When",
                      render: (e: (typeof order.events)[number]) =>
                        datetimeLabel(e.createdAt),
                    },
                    {
                      key: "eventType",
                      header: "Event",
                      render: (e: (typeof order.events)[number]) => (
                        <Badge
                          variant="secondary"
                          className="font-normal normal-case tracking-normal"
                        >
                          {e.eventType.replace(/_/g, " ")}
                        </Badge>
                      ),
                    },
                    {
                      key: "actor",
                      header: "Actor",
                      render: (e: (typeof order.events)[number]) => (
                        <>
                          <span className="font-mono text-xs">
                            {e.actor.slice(0, 8)}…
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {e.actorType ?? "—"}
                          </span>
                        </>
                      ),
                    },
                    {
                      key: "description",
                      header: "Details",
                      render: (e: (typeof order.events)[number]) =>
                        e.description ?? "—",
                    },
                  ]}
                  data={order.events}
                  rowKey="id"
                  emptyMessage="No activity."
                />
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Button
                variant="outline"
                render={<Link href={`/admin/orders/${id}/edit`} />}
              >
                <PencilIcon />
                Edit order
              </Button>
              {order.currentState !== "DELIVERED" &&
                order.currentState !== "CANCELLED" && (
                  <Button render={<Link href={`/admin/orders/${id}/state`} />}>
                    Update state
                  </Button>
                )}
              {trackHref && (
                <Button
                  variant="outline"
                  render={
                    <a
                      href={`/track/${trackHref}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <ExternalLinkIcon />
                  View tracking page
                </Button>
              )}
              {!trackHref && order.recipientToken && (
                <p className="mt-2 text-sm text-muted-foreground">
                  The recipient link carries their address, date of birth and
                  emergency contact, so it is only revealed to superadmins.
                </p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
