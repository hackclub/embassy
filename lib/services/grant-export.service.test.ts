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
  test("emits the HCB template header and a row per order", async () => {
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

  test("emits one row per unit of quantity", async () => {
    findMany.mockImplementation(async () => [
      grantOrder({ id: "order-2", quantity: 2 }),
    ]);
    const { rows } = await service.buildGrantCsv();
    expect(rows).toHaveLength(2);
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
