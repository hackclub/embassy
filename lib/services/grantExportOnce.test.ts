import { expect, mock, test } from "bun:test";

const built: unknown[][] = [];
mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("./grant-export.service", () => ({
  buildGrantCsv: async (ids: string[], status?: string) => {
    built.push([ids, status]);
    return { csv: ids.join(","), orderIds: ids };
  },
}));
const actual = await import("./fulfillment.service");
mock.module("./fulfillment.service", () => ({
  ...actual,
  // another export got to "b" first
  fulfillOrders: async () => ({ fulfilled: ["a"], skipped: ["b"] }),
}));
mock.module("./order-notify.service", () => ({
  notifyOrdersFulfilled: async () => ({ queued: 0 }),
}));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));

const { exportGrantsWithAudit } = await import("./fulfillment-admin.service");

test("a marking export lists only the orders it marked itself", async () => {
  const result = await exportGrantsWithAudit({ userId: null, auditActor: "a" }, true, ["a", "b"]);
  expect(result).toMatchObject({ csv: "a", orderIds: ["a"] });
  expect(built.at(-1)).toEqual([["a"], "FULFILLED"]);
});
