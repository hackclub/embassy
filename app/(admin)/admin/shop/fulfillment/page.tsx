import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { decryptPIIFields } from "@/lib/encryption";
import { summarizeQueue } from "@/lib/services/fulfillment.service";
import FulfillmentQueueClient from "./FulfillmentQueueClient";

export default async function AdminShopFulfillmentPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; item?: string; q?: string }>;
}) {
  const user = await requireAdminPage();

  // `requireAdminPage()` clears the ADMIN bar. A buyer's legal name and home
  // address are a separate, higher tier — SUPERADMIN only.
  const canViewPII = hasPIIAccess(user.role);

  const [orders, params] = await Promise.all([
    prisma.shopOrder.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            // Legal name and home address are PII. Selected only for a
            // superadmin: the user object is serialized verbatim into the
            // client payload below, so masking at render time would still ship
            // the address to the browser (and into the CSV export it drives).
            ...(canViewPII ? { name: true } : { name: false }),
            email: true,
            // HCA-verified address claims, NOT a confirmed shipping address for
            // this prize. Surfaced in the drawer behind a visible caveat until
            // shop orders capture their own delivery address.
            ...(canViewPII
              ? {
                  addressLine1: true,
                  addressLine2: true,
                  addressCity: true,
                  addressState: true,
                  addressPostal: true,
                  addressCountry: true,
                }
              : {
                  addressLine1: false,
                  addressLine2: false,
                  addressCity: false,
                  addressState: false,
                  addressPostal: false,
                  addressCountry: false,
                }),
          },
        },
        item: {
          select: {
            id: true,
            name: true,
            price: true,
            category: true,
            imageUrl: true,
          },
        },
        // Staff attribution for the audit trail, not buyer PII: admins need to
        // know which colleague actioned an order, so this stays at admin tier.
        fulfilledBy: { select: { id: true, name: true, email: true } },
        cancelledBy: { select: { id: true, name: true, email: true } },
      },
    }),
    searchParams,
  ]);

  const summary = summarizeQueue(orders);

  // Columns selected as `false` come back absent, so normalize to the shape
  // `QueueOrder` declares. `null` here means "withheld", which is what keeps
  // both the drawer and `ordersToCsv` empty rather than printing a placeholder.
  //
  // Address columns are decrypted here because auth.ts encrypts them at rest.
  // Without this the shipping label would print `v1:iv:ct` — and this is a
  // post-office run, so the failure mode is a parcel with no address on it.
  // decryptPIIFields returns null for a field it cannot read rather than the
  // envelope, which lands in the same withheld path as a missing column.
  const userForOrder = async (o: (typeof orders)[number]) => {
    if (!o.user) return null;
    // Only the six address columns, not all of USER_PII_FIELDS: this select does
    // not fetch firstName/lastName, and decryptPIIFields only needs the list to
    // name what to touch.
    const user = await decryptPIIFields(o.user, [
      "addressLine1",
      "addressLine2",
      "addressCity",
      "addressState",
      "addressPostal",
      "addressCountry",
    ]);
    return {
      id: user.id,
      name: user.name ?? null,
      email: user.email,
      addressLine1: user.addressLine1 ?? null,
      addressLine2: user.addressLine2 ?? null,
      addressCity: user.addressCity ?? null,
      addressState: user.addressState ?? null,
      addressPostal: user.addressPostal ?? null,
      addressCountry: user.addressCountry ?? null,
    } as const;
  };
  const usersByOrder = new Map(
    (await Promise.all(orders.map(async (o) => [o.id, await userForOrder(o)] as const))).map(
      ([id, user]) => [id, user],
    ),
  );

  return (
    <FulfillmentQueueClient
      isSuperadmin={canViewPII}
      initialFilters={{
        status: params.status,
        item: params.item,
        q: params.q,
      }}
      summary={{
        ...summary,
        oldestPendingAt: summary.oldestPendingAt?.toISOString() ?? null,
      }}
      orders={orders.map((o) => ({
        id: o.id,
        quantity: o.quantity,
        creditsSpent: o.creditsSpent,
        status: o.status,
        note: o.note,
        fulfillmentNote: o.fulfillmentNote,
        createdAt: o.createdAt.toISOString(),
        fulfilledAt: o.fulfilledAt?.toISOString() ?? null,
        cancelledAt: o.cancelledAt?.toISOString() ?? null,
        user: usersByOrder.get(o.id) ?? null,
        item: o.item,
        fulfilledBy: o.fulfilledBy,
        cancelledBy: o.cancelledBy,
      }))}
    />
  );
}
