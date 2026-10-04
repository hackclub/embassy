import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasPIIAccess, hasRole } from "@/lib/org";
import { resolveAPIKeyContext, verifyYSWSAccess } from "@/lib/ysws-context";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import { deliverOrderEmail } from "@/lib/services/email.service";
import { newRecipientToken, storeRecipientToken } from "@/lib/recipient-token";
import { isSameOrigin } from "@/lib/same-origin";
import { getBaseUrl } from "@/lib/hackatime";
import { readBodyWithLimit, BodyTooLargeError } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Cap on the JSON body. An order is a handful of short fields, so 8 KiB is
 * generous; the route handler would otherwise buffer whatever it was sent.
 */
const MAX_ORDER_BODY_BYTES = 8 * 1024;

const createOrderSchema = z.object({
  recipientEmail: z.string().email("Enter a valid recipient email"),
  recipientName: z.string().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  note: z.string().max(300).optional(),
});

/**
 * `recipientName` is the legal name a passport is issued in, so it is PII.
 *
 * An API-key caller supplied that name itself in the POST body and already
 * receives the recipient's email, so it keeps both — it is the org's own
 * fulfilment pipeline talking to itself. A *session* caller is a person with a
 * role, and only a superadmin may read a maker's legal name.
 */
function orderFields(canViewNames: boolean) {
  return {
    id: true,
    orgId: true,
    yswsId: true,
    totalQuantity: true,
    currentState: true,
    status: true,
    note: true,
    ...(canViewNames ? { recipientName: true } : { recipientName: false }),
    recipientEmail: true,
    createdAt: true,
    updatedAt: true,
  } as const;
}

const ORDER_FIELDS = orderFields(true);

export async function POST(req: Request) {
  // An API-key caller is not a browser and sends no Origin, so this only
  // rejects cross-site browser posts, which is what CSRF needs.
  if (!isSameOrigin(req, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rl = await rateLimit(req, RATE_LIMITS.orders);
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const context = await resolveAPIKeyContext(req, "orders:write");
  if (!context) {
    return NextResponse.json(
      { error: "Unauthorized. Provide a valid API key or sign in as an organizer." },
      { status: 401 }
    );
  }

  // Route handlers have no bodySizeLimit, so req.json() would buffer an
  // arbitrarily large body. An order is a handful of short fields; 8 KiB is
  // generous. Mirrors the capped read in app/api/feedback.
  let body: unknown;
  try {
    const raw = await readBodyWithLimit(req, MAX_ORDER_BODY_BYTES);
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return NextResponse.json({ error: "Request body too large" }, { status: 413 });
    }
    body = {};
  }
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  if (context.actorType === "api") {
    if (!context.yswsId) {
      return NextResponse.json(
        { error: "No YSWS associated with this API key" },
        { status: 400 }
      );
    }
  } else {
    if (!context.yswsId) {
      return NextResponse.json(
        { error: "No active YSWS found for your organization" },
        { status: 400 }
      );
    }
    const access = await verifyYSWSAccess(context.actorId, context.yswsId);
    if (!access) {
      return NextResponse.json(
        { error: "You are not authorized for this YSWS" },
        { status: 403 }
      );
    }
  }

  const email = parsed.data.recipientEmail.toLowerCase().trim();
  const linkedUser = await prisma.user.findUnique({ where: { email } });

  const token = await newRecipientToken();

  const order = await prisma.passportOrder.create({
    data: {
      orgId: context.orgId,
      yswsId: context.yswsId,
      totalQuantity: 1,
      currentState: "AWAITING_RECIPIENT_DETAILS",
      status: "PENDING",
      note: parsed.data.note ?? null,
      createdFrom: context.actorType === "api" ? "api" : "dashboard",
      recipientName: parsed.data.recipientName,
      recipientEmail: email,
      createdByUserId: linkedUser?.id ?? null,
      recipients: email ? {
        create: {
          email,
          name: parsed.data.recipientName,
          userId: linkedUser?.id ?? null,
        },
      } : undefined,
    },
    select: ORDER_FIELDS,
  });
  await storeRecipientToken(order.id, token);

  await deliverOrderEmail(order.id, "created");

  return NextResponse.json({ order }, { status: 201 });
}

export async function GET(req: Request) {
  const rl = await rateLimit(req, RATE_LIMITS.orders);
  if (!rl.allowed) {
    return createRateLimitResponse(rl);
  }

  const context = await resolveAPIKeyContext(req, "orders:read");
  if (!context) {
    return NextResponse.json(
      { error: "Unauthorized. Provide a valid API key or sign in as an organizer." },
      { status: 401 }
    );
  }

  if (context.actorType === "api") {
    if (!context.yswsId) {
      return NextResponse.json(
        { error: "No YSWS associated with this API key" },
        { status: 400 }
      );
    }
    const orders = await prisma.passportOrder.findMany({
      where: { yswsId: context.yswsId },
      orderBy: { createdAt: "desc" },
      select: ORDER_FIELDS,
    });
    return NextResponse.json({ orders });
  }

  const user = await getCurrentUserWithRole();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sessionFields = orderFields(hasPIIAccess(user.role));

  if (hasRole(user.role, "ADMIN")) {
    const orders = await prisma.passportOrder.findMany({
      where: { orgId: context.orgId },
      orderBy: { createdAt: "desc" },
      select: sessionFields,
    });
    return NextResponse.json({ orders });
  }

  const accessibleYSWSes = await prisma.organizerYSWSMembership.findMany({
    where: { userId: user.id },
    select: { yswsId: true },
  });
  const yswsIds = accessibleYSWSes.map((m) => m.yswsId);

  const orders = await prisma.passportOrder.findMany({
    where: {
      orgId: context.orgId,
      yswsId: { in: yswsIds },
    },
    orderBy: { createdAt: "desc" },
    select: sessionFields,
  });

  return NextResponse.json({ orders });
}