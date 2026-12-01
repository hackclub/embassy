import { beforeEach, describe, expect, mock, test } from "bun:test";

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);

function grantOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    quantity: 1,
    status: "PENDING",
    item: { name: "SSD! ($50 grant)", grantAmountCents: 5000 },
    user: { email: "maker@example.com" },
    ...overrides,
  };
}

const findMany = mock(async () => [grantOrder()]);
mock.module("@/lib/prisma", () => ({
  prisma: {
    shopOrder: { findMany },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({}),
  },
}));
mock.module("@/lib/audit", () => ({ auditLog }));

const service = await import("./grant-export.service");

beforeEach(() => {
  findMany.mockClear();
  auditLog.mockClear();
});

describe("purposeForGrantItem", () => {
  test("strips the trailing amount from a parenthetical name", () => {
    expect(service.purposeForGrantItem("SSD! ($50 grant)")).toBe("SSD!");
    expect(service.purposeForGrantItem("wallet or purse! ($10 grant)")).toBe(
      "wallet or purse!",
    );
    expect(service.purposeForGrantItem("Phone grant (100$)")).toBe("Phone grant");
  });

  test("strips a leading dollar amount from the name", () => {
    expect(service.purposeForGrantItem("$10 Domain grant")).toBe("Domain grant");
    expect(service.purposeForGrantItem("10$ proton grant")).toBe("proton grant");
  });

  test("caps the purpose at 30 characters", () => {
    expect(
      service.purposeForGrantItem(
        "a really long item name that goes far beyond thirty characters!",
      ).length,
    ).toBe(30);
  });
});

describe("buildGrantCsv", () => {
  test("emits the HCB template header and one row per email and purpose", async () => {
    findMany.mockImplementation(async () => [grantOrder()]);
    const { csv, rows, orderIds } = await service.buildGrantCsv();
    expect(rows).toHaveLength(1);
    expect(orderIds).toEqual(["order-1"]);
    expect(csv.split("\r\n")[0]).toBe(service.GRANT_CSV_HEADER.join(","));
    expect(csv).toContain("maker@example.com,5000,SSD!,");
    expect(csv).toContain(service.GRANT_INSTRUCTIONS);
    expect(csv).toContain("false");
    expect(csv).toContain("true");
  });

  test("stacks quantity into a single row", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "order-2", quantity: 2 }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountCents).toBe(10000);
    expect(rows[0]?.quantity).toBe(2);
  });

  test("stacks orders with the same email and purpose into one card", async () => {
    findMany.mockImplementation(async () =>
      Array.from({ length: 5 }, (_, index) =>
        grantOrder({
          id: `watch-${index}`,
          item: { name: "watch! ($10 grant)", grantAmountCents: 1000 },
        }),
      ),
    );
    const { rows, csv, orderIds } = await service.buildGrantCsv();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountCents).toBe(5000);
    expect(rows[0]?.quantity).toBe(5);
    expect(rows[0]?.orderIds).toHaveLength(5);
    expect(orderIds).toHaveLength(5);
    expect(csv).toContain("maker@example.com,5000,watch!,");
  });

  test("neutralizes formula-leading cells", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ item: { name: "=SUM(A1) ($10 grant)", grantAmountCents: 1000 } }),
    ]);
    const { csv } = await service.buildGrantCsv();
    expect(csv).toContain("maker@example.com,1000,'=SUM(A1),");
  });

  test("keeps different purposes apart for the same email", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "watch-1", item: { name: "watch! ($10 grant)", grantAmountCents: 1000 } }),
      grantOrder({ id: "domain-1", item: { name: "domain ($20 grant)", grantAmountCents: 2000 } }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.purpose).sort()).toEqual(["domain", "watch!"]);
    expect(rows.map((row) => row.amountCents).sort()).toEqual([1000, 2000]);
  });

  test("keeps the same purpose apart for different emails", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "a", user: { email: "a@example.com" } }),
      grantOrder({ id: "b", user: { email: "b@example.com" } }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.email).sort()).toEqual(["a@example.com", "b@example.com"]);
  });

  test("prefers the grant email over the login email", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ user: { email: "login@example.com", grantEmail: "grants@example.com" } }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows.map((row) => row.email)).toEqual(["grants@example.com"]);
  });

  test("skips orders whose item has no grant amount", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ item: { name: "STICKERS!", grantAmountCents: null } }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(0);
  });

  test("rejects the whole export when any row is invalid", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "bad-1", user: { email: "not-an-email" } }),
    ]);
    const error = await service.buildGrantCsv().catch((err) => err);
    expect(error).toBeInstanceOf(service.GrantExportError);
    expect(error.issues.join(" ")).toContain("bad-1");
    expect(error.issues.join(" ")).toContain("Row 1");
  });
});

describe("sourcing fallback grants", () => {
  const fallbackOrder = (overrides: Record<string, unknown> = {}) =>
    grantOrder({
      id: "fallback-1",
      quantity: 2,
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: 1234,
      item: { name: "Mechanical keyboard", grantAmountCents: null },
      ...overrides,
    });

  test("asks for pending orders that are item grants or fallback grants", async () => {
    findMany.mockImplementation(async () => []);
    await service.listExportableGrants();
    const args = findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }];
    expect(args[0].where).toEqual({
      status: "PENDING",
      OR: [
        { item: { grantAmountCents: { not: null } } },
        { fulfillmentMethod: "GRANT", fallbackGrantCents: { not: null } },
      ],
    });
  });

  test("uses the stored total without multiplying by quantity", async () => {
    findMany.mockImplementation(async () => [fallbackOrder()]);
    const { rows, orderIds } = await service.buildGrantCsv();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountCents).toBe(1234);
    expect(rows[0]?.quantity).toBe(2);
    expect(orderIds).toEqual(["fallback-1"]);
  });

  test("stacks a fallback with an item grant of the same purpose", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "plain", item: { name: "Mechanical keyboard", grantAmountCents: 1000 } }),
      fallbackOrder({ quantity: 1 }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amountCents).toBe(2234);
  });

  test("grantTotalCents ignores a fallback amount unless the method is grant", () => {
    expect(
      service.grantTotalCents({
        quantity: 3,
        fulfillmentMethod: "SHIPPED",
        fallbackGrantCents: 999,
        item: { grantAmountCents: 100 },
      }),
    ).toBe(300);
    expect(service.grantTotalCents({ quantity: 1, item: { grantAmountCents: null } })).toBeNull();
  });
});

