import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole, orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { redirect } from "next/navigation";
import { AlertTriangleIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import StatusBadge from "@/components/console/status-badge";
import { mapOrderStateToVariant } from "@/components/console/status-variant";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import OrderStateForm from "../OrderStateForm";

export default async function AdminOrderStatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const { id } = await params;

  const order = await prisma.passportOrder.findFirst({
    where: { id, ...orgScopeWhere(await orgScopeForActor(user)) },
    select: { id: true, currentState: true, status: true },
  });

  if (!order) {
    redirect("/admin/orders");
  }

  const isTerminal = order.currentState === "DELIVERED";

  return (
    <>
      <PageHeader
        title="Update order state"
        description="Changes are recorded in the order activity feed."
        backHref={`/admin/orders/${id}`}
        backLabel="Back to order"
      />

      {isTerminal && (
        <Alert className="mb-6 border-govuk-black bg-govuk-yellow text-govuk-black">
          <AlertTriangleIcon />
          <AlertTitle>This order is already delivered</AlertTitle>
          <AlertDescription className="text-govuk-black">
            Updating the state will move it back into the pipeline and notify
            anyone watching the tracking page.
          </AlertDescription>
        </Alert>
      )}

      <Section
        title="Current state"
        action={<StatusBadge variant={mapOrderStateToVariant(order.currentState)} />}
      >
        <OrderStateForm
          orderId={order.id}
          currentState={order.currentState}
          status={order.status}
          allowCancel={hasRole(user.role, "SUPERADMIN")}
        />
      </Section>
    </>
  );
}
