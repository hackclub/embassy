import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import OrderEditForm from "../OrderEditForm";

export default async function AdminOrderEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const { id } = await params;

  // `recipientName` is the legal name the passport is issued in. It is used as
  // an editable input's default value, so it must not be fetched — let alone
  // prefilled into the DOM — for anyone below SUPERADMIN.
  const canViewPII = hasPIIAccess(user.role);

  const order = await prisma.passportOrder.findUnique({
    where: { id },
    select: {
      id: true,
      ...(canViewPII ? { recipientName: true } : { recipientName: false }),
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
          canViewName={canViewPII}
          recipientName={order.recipientName ?? ""}
          recipientEmail={order.recipientEmail ?? ""}
          note={order.note ?? ""}
        />
      </Section>
    </>
  );
}
