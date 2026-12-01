import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type Order = {
  user: {
    slackId: string | null;
    slackDmConsent: "ALLOWED" | "DENIED" | null;
    slackUnreachableAt: Date | null;
  } | null;
};

let orders: Order[];
let createError: Error | null;

const findMany = mock(async () => orders);
const findFirstUser = mock(async () => null);
const createDm = mock(async (args: { data: Record<string, unknown> }) => {
  if (createError) throw createError;
  return { id: `dm-${args.data.slackId}` };
});

mock.module("@/lib/prisma", () => ({
  prisma: {
    shopOrder: { findMany },
    user: { findFirst: findFirstUser },
    slackDirectDm: { create: createDm },
  },
}));

const { notifyOrdersFulfilled, orderFulfilledDm } = await import(
  "@/lib/services/order-notify.service"
);

function owner(
  slackId: string | null = "U1",
  slackDmConsent: "ALLOWED" | "DENIED" | null = "ALLOWED",
  slackUnreachableAt: Date | null = null,
): Order {
  return { user: { slackId, slackDmConsent, slackUnreachableAt } };
}

function queuedSlackIds(): unknown[] {
  return createDm.mock.calls.map(
    (call) => (call[0] as { data: { slackId: string } }).data.slackId,
  );
}

beforeEach(() => {
  process.env.FEATURE_SLACK = "true";
  process.env.SLACK_BOT_TOKEN = "token";
  mock.clearAllMocks();
  orders = [];
  createError = null;
});

afterEach(() => {
  delete process.env.FEATURE_SLACK;
  delete process.env.SLACK_BOT_TOKEN;
});

describe("notifyOrdersFulfilled", () => {
  it("queues one DM per person across their fulfilled orders", async () => {
    orders = [owner("U1"), owner("U1"), owner("U2")];
    const result = await notifyOrdersFulfilled(["a", "b", "c"]);
    expect(queuedSlackIds()).toEqual(["U1", "U2"]);
    expect(result).toEqual({ queued: 2, skippedOrders: 0 });
  });

  it("queues the fulfillment copy", async () => {
    orders = [owner("U1")];
    await notifyOrdersFulfilled(["a"]);
    const [call] = createDm.mock.calls as unknown as [
      {
        data: {
          slackId: string;
          message: string;
          createdById: string | null;
          userId: string | null;
          blocks?: unknown;
        };
      },
    ][];
    expect(call?.[0].data).toEqual({
      slackId: "U1",
      message: orderFulfilledDm,
      createdById: null,
      userId: null,
      blocks: undefined,
    });
    expect(orderFulfilledDm).toContain(
      "_orpheus looks at the order list whole room long_",
    );
    expect(orderFulfilledDm).toContain("YOUR ORDER HAS BEEN FULFILLED");
    expect(orderFulfilledDm).toContain("lookout for an email");
    expect(orderFulfilledDm).toContain("wait for a DM from the org");
  });

  it("skips owners with no Slack, an opt-out, or an unreachable account", async () => {
    orders = [
      owner(null),
      owner("U2", "DENIED"),
      owner("U3", "ALLOWED", new Date()),
      owner("U4"),
    ];
    const result = await notifyOrdersFulfilled(["a", "b", "c", "d"]);
    expect(queuedSlackIds()).toEqual(["U4"]);
    expect(result).toEqual({ queued: 1, skippedOrders: 3 });
  });

  it("does nothing when Slack is off", async () => {
    process.env.FEATURE_SLACK = "false";
    orders = [owner("U1")];
    const result = await notifyOrdersFulfilled(["a"]);
    expect(createDm).not.toHaveBeenCalled();
    expect(result).toEqual({ queued: 0, skippedOrders: 0 });
  });

  it("does nothing without orders", async () => {
    const result = await notifyOrdersFulfilled([]);
    expect(findMany).not.toHaveBeenCalled();
    expect(result).toEqual({ queued: 0, skippedOrders: 0 });
  });

  it("keeps going when one DM cannot be queued", async () => {
    orders = [owner("U1"), owner("U2")];
    createError = new Error("database down");
    const result = await notifyOrdersFulfilled(["a", "b"]);
    expect(createDm).toHaveBeenCalledTimes(2);
    expect(result.queued).toBe(0);
  });
});
