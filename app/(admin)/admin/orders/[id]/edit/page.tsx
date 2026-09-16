import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import OrderEditForm from "../OrderEditForm";

export default async function AdminOrderEditPage({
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
    select: {
      id: true,
      recipientName: true,
      recipientEmail: true,
      note: true,
      currentState: true,
    },
  });

  if (!order) {
    redirect("/admin/orders");
  }

  return (
    <>
      <PageHeader
        title="Edit order"
        description={`Update recipient details for order ${id.slice(0, 8)}…`}
        backHref={`/admin/orders/${id}`}
        backLabel="Back to order"
      />

      <Section title="Order details">
        <OrderEditForm
          orderId={order.id}
          recipientName={order.recipientName ?? ""}
          recipientEmail={order.recipientEmail ?? ""}
          note={order.note ?? ""}
        />
      </Section>
    </>
  );
}
