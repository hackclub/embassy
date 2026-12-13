import { beforeEach, expect, mock, test } from "bun:test";
import type { AriWebhookEvent } from "@hackclub/ari";
import type { ReviewSource } from "./shared";

const applied: string[] = [];
const audited: string[] = [];
const notified: string[] = [];
let heldApproval = false;
const seenDeliveries = new Set<string>();
const row = {
  id: "s1",
  userId: "maker",
  reviewPlatform: "thesis" as string | null,
  ariSubmissionId: "TH-1" as string | null,
  reviewSequence: null as number | null,
};

const tx = {
  ariWebhookDelivery: {
    createMany: async ({ data }: { data: Array<{ deliveryId: string }> }) => {
      const key = data.map((entry) => entry.deliveryId).join();
      if (seenDeliveries.has(key)) return { count: 0 };
      seenDeliveries.add(key);
      return { count: 1 };
    },
  },
  submission: {
    findUnique: async () => structuredClone(row),
    findMany: async () => [],
    update: async ({ data }: { data: { reviewSequence: number } }) => {
      Object.assign(row, data);
      return row;
    },
  },
};

mock.module("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (run: (client: typeof tx) => unknown) => run(tx),
  },
}));
mock.module("@/lib/audit", () => ({
  auditLog: async ({ action }: { action: string }) => {
    audited.push(action);
  },
}));
mock.module("next/cache", () => ({ revalidatePath: () => {} }));
mock.module("@/lib/services/review-notify.service", () => ({
  notifyMakerOfReview: async (id: string) => {
    notified.push(id);
  },
}));
mock.module("@/lib/submission-accounting", () => ({
  lockSubmissionUser: async () => {},
}));
mock.module("./apply", () => ({
  applyEvent: async (_tx: unknown, event: { event: string }) => {
    applied.push(event.event);
    if (!heldApproval) return null;
    return {
      id: "s1",
      action: "SUBMISSION_APPROVAL_HELD",
      description: "held",
      afterValue: {},
    };
  },
}));
mock.module("./stage", () => ({
  applyStageEvent: async () => {},
  stageEventNames: new Set<string>(),
}));

const isolatedModule = "./deliver?isolated=deliver";
const { deliverReviewEvent } = (await import(
  isolatedModule
)) as typeof import("./deliver");

const warnings: unknown[] = [];
const source = {
  platform: "thesis",
  actor: "thesis",
  label: "Thesis",
  log: {
    warn: (...args: unknown[]) => warnings.push(args),
    error: () => {},
    info: () => {},
  },
} as unknown as ReviewSource;

let deliveryCounter = 0;
function deliver(sequence?: number): Promise<Response> {
  deliveryCounter += 1;
  const event = {
    event: "review.requeued",
    id: "TH-1",
    external_id: "s1",
    ...(sequence === undefined ? {} : { sequence }),
  } as unknown as AriWebhookEvent;
  return deliverReviewEvent(event, `delivery-${deliveryCounter}`, source);
}

beforeEach(() => {
  applied.length = 0;
  audited.length = 0;
  notified.length = 0;
  heldApproval = false;
  warnings.length = 0;
  seenDeliveries.clear();
  row.reviewSequence = null;
});

test("a sequence-less copy is ignored once the ship has a stored sequence", async () => {
  expect((await deliver(3)).status).toBe(204);
  expect(row.reviewSequence).toBe(3);
  expect(applied).toEqual(["review.requeued"]);

  expect((await deliver()).status).toBe(204);
  expect(applied).toEqual(["review.requeued"]);
  expect(row.reviewSequence).toBe(3);
  expect(warnings).toHaveLength(1);
});

test("a v1-only ship with no stored sequence still applies sequence-less deliveries", async () => {
  expect((await deliver()).status).toBe(204);
  expect((await deliver()).status).toBe(204);
  expect(applied).toEqual(["review.requeued", "review.requeued"]);
  expect(row.reviewSequence).toBeNull();
});

test("a sequenced delivery that is not newer is still ignored, and a newer one applies", async () => {
  row.reviewSequence = 5;
  await deliver(5);
  await deliver(4);
  expect(applied).toEqual([]);
  await deliver(6);
  expect(applied).toEqual(["review.requeued"]);
  expect(row.reviewSequence).toBe(6);
});

test("a held approval is acked, audited and stores the sequence without messaging the maker", async () => {
  heldApproval = true;
  expect((await deliver(7)).status).toBe(204);
  expect(row.reviewSequence).toBe(7);
  expect(audited).toEqual(["SUBMISSION_APPROVAL_HELD"]);
  expect(notified).toEqual([]);
});
