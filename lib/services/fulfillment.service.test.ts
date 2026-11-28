import { beforeEach, describe, expect, mock, test } from "bun:test";

type OrderRow = {
  status: string;
  fulfillmentMethod: string | null;
  item: { grantAmountCents: number | null };
};

let orders: Record<string, OrderRow> = {};
type UpdateArgs = {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
};

const updateMany = mock<(args: UpdateArgs) => Promise<{ count: number }>>(
  async (args) => {
    const id = args.where.id;
    if (typeof id !== "string") return { count: 0 };
    const row = orders[id];
    if (!row || row.status !== args.where.status) return { count: 0 };
    if (row.fulfillmentMethod === "GRANT" || row.item.grantAmountCents !== null)
      return { count: 0 };
    return { count: 1 };
  },
);
const findUnique = mock(
  async ({ where }: { where: { id: string } }) => orders[where.id] ?? null,
);
const shopOrder = { updateMany, findUnique };
mock.module("@/lib/prisma", () => ({
  prisma: {
    shopOrder,
    $transaction: async (
      run: (transaction: { shopOrder: typeof shopOrder }) => unknown,
    ) => run({ shopOrder }),
  },
}));
mock.module("./shop.service", () => ({ refundOrder: mock() }));

const service = await import("./fulfillment.service");

beforeEach(() => {
  updateMany.mockClear();
  orders = {
    shipped: {
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      item: { grantAmountCents: null },
    },
    grantMethod: {
      status: "FULFILLED",
      fulfillmentMethod: "GRANT",
      item: { grantAmountCents: null },
    },
    grantItem: {
      status: "FULFILLED",
      fulfillmentMethod: null,
      item: { grantAmountCents: 500 },
    },
  };
});

describe("reopenOrders", () => {
  test("reopens a shipped order", async () => {
    const result = await service.reopenOrders(["shipped"]);
    expect(result).toEqual({ reopened: ["shipped"], skipped: [] });
  });

  test("skips an order sent as a grant", async () => {
    const result = await service.reopenOrders(["grantMethod"]);
    expect(result).toEqual({ reopened: [], skipped: ["grantMethod"] });
  });

  test("skips an order whose item is a grant item", async () => {
    const result = await service.reopenOrders(["grantItem"]);
    expect(result).toEqual({ reopened: [], skipped: ["grantItem"] });
  });

  test("puts the grant exclusion in the atomic claim", async () => {
    await service.reopenOrders(["shipped"]);
    const where = updateMany.mock.calls[0]?.[0].where;
    expect(JSON.stringify(where)).toContain("grantAmountCents");
  });
});

describe("reopenOrder", () => {
  test("explains that grant orders were already paid", async () => {
    await expect(service.reopenOrder("grantMethod")).rejects.toMatchObject({
      code: "not_reopenable",
      message: expect.stringContaining("paid out"),
    });
  });
});
