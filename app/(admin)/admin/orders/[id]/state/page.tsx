import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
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
  const user = await getCurrentUserWithRole();
  const { id } = await params;

  if (!user || !hasRole(user.role, "ADMIN")) {
    redirect("/admin");
  }

  const order = await prisma.passportOrder.findUnique({
    where: { id },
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
        <Alert className="mb-6 border-amber-300 bg-amber-50 text-amber-950">
          <AlertTriangleIcon className="text-amber-600" />
          <AlertTitle>This order is already delivered</AlertTitle>
          <AlertDescription>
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
