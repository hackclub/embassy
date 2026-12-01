import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { isSlackEnabled } from "@/lib/slack";
import { queueDirectDm } from "./slack-direct.service";

const notifyLog = createLogger({ component: "order-notify" });

export const orderFulfilledDm = [
  "_orpheus looks at the order list whole room long_",
  "",
  "Hey!!! YOUR ORDER HAS BEEN FULFILLED :yayayayayay:",
  "",
  "If it's a grant, lookout for an email! Otherwise, wait for a DM from the org. If it takes too long, feel free to bump us.",
  "",
  "Looking forward to seeing what you ship next!",
].join("\n");

export interface OrderNotifyResult {
  queued: number;
  skippedOrders: number;
}

export async function notifyOrdersFulfilled(
  orderIds: readonly string[],
): Promise<OrderNotifyResult> {
  const result: OrderNotifyResult = { queued: 0, skippedOrders: 0 };
  if (orderIds.length === 0 || !isSlackEnabled()) return result;

  const orders = await prisma.shopOrder.findMany({
    where: { id: { in: [...orderIds] } },
    select: {
      user: {
        select: {
          slackId: true,
          slackDmConsent: true,
          slackUnreachableAt: true,
        },
      },
    },
  });

  const recipients = new Set<string>();
  for (const order of orders) {
    const user = order.user;
    const slackId = user?.slackId?.trim();
    if (!slackId || user.slackDmConsent === "DENIED" || user.slackUnreachableAt) {
      result.skippedOrders += 1;
      continue;
    }
    recipients.add(slackId);
  }

  for (const slackId of recipients) {
    try {
      const queued = await queueDirectDm({
        slackId,
        message: orderFulfilledDm,
        createdById: null,
      });
      if (queued.ok) result.queued += 1;
    } catch (error) {
      notifyLog.error(
        {
          slackId,
          err: error instanceof Error ? error.message : String(error),
        },
        "could not queue fulfilled-order DM",
      );
    }
  }

  return result;
}
