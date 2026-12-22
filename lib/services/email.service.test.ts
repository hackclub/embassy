import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";

process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.FEATURE_EMAIL = "true";
process.env.EMAIL_PROVIDER = "mailpit";

type Row = {
  id: string;
  orderId: string;
  eventType: string;
  status: string;
  recipientEmail: string;
};

let rows: Row[];
let storedToken: string;
let storedEmail: string;

mock.module("@/lib/prisma", () => ({
  prisma: {
    passportOrder: {
      findUnique: async () => ({
        id: "order-1",
        recipientEmail: storedEmail,
        recipientName: "Maker",
        recipientToken: storedToken,
        ysws: null,
        org: null,
        shipments: [],
      }),
    },
    emailDelivery: {
      findFirst: async ({ where }: { where: Partial<Row> }) =>
        rows.find((row) => row.orderId === where.orderId && row.eventType === where.eventType) ??
        null,
      updateMany: async ({ where, data }: { where: Partial<Row>; data: Partial<Row> }) => {
        const found = rows.filter(
          (row) => row.orderId === where.orderId && row.eventType === where.eventType,
        );
        found.forEach((row) => Object.assign(row, data));
        return { count: found.length };
      },
      create: async ({ data }: { data: Omit<Row, "id"> }) => upsertRow(data, false),
      upsert: async ({ create }: { create: Omit<Row, "id"> }) => upsertRow(create, true),
    },
  },
}));

function upsertRow(data: Omit<Row, "id">, replace: boolean): Row {
  const index = rows.findIndex(
    (row) => row.orderId === data.orderId && row.eventType === data.eventType,
  );
  if (index >= 0 && !replace) throw new Error("unique constraint");
  const row = { ...data, id: "delivery-1" };
  if (index >= 0) rows[index] = row;
  else rows.push(row);
  return row;
}

const realFetch = globalThis.fetch;
let sentBodies: string[];
let providerStatus: number;

const { encryptPII } = await import("@/lib/encryption");
const { deliverOrderEmail } = await import("@/lib/services/email.service");

beforeEach(async () => {
  rows = [];
  sentBodies = [];
  providerStatus = 200;
  process.env.FEATURE_EMAIL = "true";
  storedEmail = "maker@example.com";
  storedToken = await encryptPII("old-token");
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentBodies.push(String(init?.body));
    return new Response("{}", { status: providerStatus });
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("passport order email", () => {
  it("does not send the same email twice", async () => {
    await deliverOrderEmail("order-1", "created");
    await deliverOrderEmail("order-1", "created");
    expect(sentBodies).toHaveLength(1);
  });

  it("sends the new link when the tracking token was replaced", async () => {
    await deliverOrderEmail("order-1", "created");
    storedToken = await encryptPII("new-token");
    await deliverOrderEmail("order-1", "created", { resend: true });
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[1]).toContain("/track/new-token");
  });

  it("queues a resend for the address on the order now", async () => {
    await deliverOrderEmail("order-1", "created");
    process.env.FEATURE_EMAIL = "false";
    storedEmail = "corrected@example.com";
    await deliverOrderEmail("order-1", "created", { resend: true });
    expect(rows[0]).toMatchObject({ status: "pending", recipientEmail: "corrected@example.com" });
  });

  it("reports whether the email went out", async () => {
    expect(await deliverOrderEmail("order-1", "created")).toBe("sent");
    providerStatus = 500;
    expect(await deliverOrderEmail("order-1", "created", { resend: true })).toBe("failed");
    process.env.FEATURE_EMAIL = "false";
    expect(await deliverOrderEmail("order-1", "created", { resend: true })).toBe("queued");
    storedEmail = "";
    expect(await deliverOrderEmail("order-1", "created", { resend: true })).toBe("skipped");
  });

  it("leaves a failed resend in the queue", async () => {
    await deliverOrderEmail("order-1", "created");
    providerStatus = 500;
    await deliverOrderEmail("order-1", "created", { resend: true });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("failed");
  });
});
