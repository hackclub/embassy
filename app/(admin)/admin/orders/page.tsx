import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import AdminOrdersClient from "./OrdersClient";

export default async function AdminOrdersPage() {
  const user = await requireAdminPage();

  // `requireAdminPage()` clears the ADMIN bar. `recipientName` is the legal
  // name a passport is issued in, so it is a SUPERADMIN-only field.
  const canViewPII = hasPIIAccess(user.role);

  const [orders, yswses] = await Promise.all([
    prisma.passportOrder.findMany({
      orderBy: { createdAt: "desc" },
      // Explicit select, matching OrderRow exactly. Spreading whole rows sent
      // `recipientToken` (AES-GCM ciphertext) *and* `recipientTokenHash` — the
      // lookup key for that ciphertext — into a client component that uses
      // neither. Narrowing here is free; there is no reason for the token pair
      // to reach the browser at all.
      select: {
        id: true,
        // Gated in the query: these rows are a client-component prop, so
        // masking after the fetch would still ship the legal name to the
        // browser in the RSC payload.
        ...(canViewPII ? { recipientName: true } : { recipientName: false }),
        recipientEmail: true,
        currentState: true,
        status: true,
        createdAt: true,
        org: { select: { name: true } },
        ysws: { select: { name: true, id: true } },
      },
    }),
    prisma.ySWS.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const orderRows = orders.map((o) => ({
    id: o.id,
    recipientName: o.recipientName ?? null,
    recipientEmail: o.recipientEmail,
    currentState: o.currentState,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    org: { name: o.org.name },
    ysws: o.ysws ? { id: o.ysws.id, name: o.ysws.name } : null,
  }));

  return (
    <AdminOrdersClient
      initialOrders={orderRows}
      initialYswses={yswses}
      canViewPII={canViewPII}
    />
  );
}